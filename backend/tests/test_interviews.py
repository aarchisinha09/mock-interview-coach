"""
Happy-path and error-path tests for Step 6 & 7 interview scoring,
completion, duplicate-submission guard, summary fallback, and history.

Uses in-memory ASGI calls (no background server started) and mocks
Supabase + Gemini so tests run deterministically in ~1 second.
"""

import asyncio
import unittest
from copy import deepcopy
from unittest.mock import patch

import httpx

import main
from auth import AuthenticatedUser, get_current_user
from schemas import AnswerEvaluation
from services.gemini_service import GeminiServiceError


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    """Minimal in-memory query builder mimicking supabase-py table operations."""

    def __init__(self, db: dict, table_name: str):
        self.db = db
        self.table_name = table_name
        self._filters: list = []
        self._order_col = None
        self._order_desc = False
        self._op = "select"
        self._payload = None

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def eq(self, col, val):
        self._filters.append(lambda row: str(row.get(col)) == str(val))
        return self

    def in_(self, col, vals):
        val_set = {str(v) for v in vals}
        self._filters.append(lambda row: str(row.get(col)) in val_set)
        return self

    def order(self, col, desc=False):
        self._order_col = col
        self._order_desc = desc
        return self

    def execute(self):
        rows = self.db[self.table_name]
        matched = [r for r in rows if all(f(r) for f in self._filters)]

        if self._op == "select":
            if self._order_col:
                matched = sorted(
                    matched,
                    key=lambda r: r.get(self._order_col),
                    reverse=self._order_desc,
                )
            return FakeResult(deepcopy(matched))

        if self._op == "update":
            updated = []
            for r in matched:
                r.update(self._payload)
                updated.append(deepcopy(r))
            return FakeResult(updated)

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            rows.extend(deepcopy(items))
            return FakeResult(deepcopy(items))

        return FakeResult([])


class FakeSupabase:
    def __init__(self, db: dict):
        self.db = db

    def table(self, name: str):
        return FakeQuery(self.db, name)


def make_seed_db():
    return {
        "resumes": [
            {
                "id": "res-1",
                "user_id": "user-1",
                "extracted_text": "Built Enterprise AI Operations Copilot and Fintech Portfolio Tracker.",
            }
        ],
        "interviews": [
            {
                "id": "int-1",
                "user_id": "user-1",
                "resume_id": "res-1",
                "role": "Backend Python Developer",
                "status": "in_progress",
                "overall_score": None,
                "created_at": "2026-12-24T10:00:00+00:00",
            }
        ],
        "interview_questions": [
            {
                "id": "q-1",
                "interview_id": "int-1",
                "user_id": "user-1",
                "question_number": 1,
                "question_text": "Walk through how you designed Enterprise AI Operations Copilot.",
                "user_answer": None,
                "relevance_score": None,
                "depth_score": None,
                "clarity_score": None,
                "feedback": None,
                "answered_at": None,
                "created_at": "2026-12-24T10:00:01+00:00",
            },
            {
                "id": "q-2",
                "interview_id": "int-1",
                "user_id": "user-1",
                "question_number": 2,
                "question_text": "How did you handle latency and data consistency in Fintech Portfolio Tracker?",
                "user_answer": None,
                "relevance_score": None,
                "depth_score": None,
                "clarity_score": None,
                "feedback": None,
                "answered_at": None,
                "created_at": "2026-12-24T10:00:02+00:00",
            },
        ],
    }


SAMPLE_EVAL = AnswerEvaluation(
    relevance_score=9,
    depth_score=8,
    clarity_score=8,
    verdict="Strong grounded answer covering architecture and measurable impact.",
    strengths=["Referenced concrete project details", "Clear problem-to-solution structure"],
    missing_points=["Could mention failure recovery and rate-limiting trade-offs"],
    sample_answer="In Enterprise AI Operations Copilot, I designed a FastAPI orchestration layer with strict Pydantic validation and fallback retries.",
)


class InterviewFlowTests(unittest.TestCase):
    def setUp(self):
        self.db = make_seed_db()
        self.fake_sb = FakeSupabase(self.db)
        main.app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
            id="user-1",
            email="test@example.com",
            access_token="valid-token",
        )

    def tearDown(self):
        main.app.dependency_overrides.clear()

    def _request(self, method: str, path: str, **kwargs):
        async def _call():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=main.app),
                base_url="http://test",
            ) as client:
                return await client.request(method, path, **kwargs)

        return asyncio.run(_call())

    def test_happy_path_submit_all_and_history_review(self):
        with (
            patch("routers.interviews.get_user_supabase_client", return_value=self.fake_sb),
            patch("routers.interviews.evaluate_answer", return_value=SAMPLE_EVAL),
            patch(
                "services.gemini_service.genai.Client",
                side_effect=RuntimeError("Force deterministic summary fallback"),
            ),
        ):
            # 1. Submit Q1 -> stays in_progress
            r1 = self._request(
                "POST",
                "/interviews/int-1/questions/q-1/answer",
                json={"answer": "I built an async FastAPI pipeline with Pydantic validation and caching."},
            )
            self.assertEqual(r1.status_code, 200)
            body1 = r1.json()
            self.assertEqual(body1["interview_status"], "in_progress")
            self.assertEqual(body1["answered_count"], 1)
            self.assertEqual(body1["question"]["relevance_score"], 9)
            self.assertEqual(body1["question"]["feedback_detail"]["verdict"], SAMPLE_EVAL.verdict)

            # 2. Duplicate submit on Q1 -> 409 Conflict
            r_dup = self._request(
                "POST",
                "/interviews/int-1/questions/q-1/answer",
                json={"answer": "Trying to submit Q1 a second time."},
            )
            self.assertEqual(r_dup.status_code, 409)

            # 3. Submit Q2 (final question) -> auto-transitions to completed + summary
            r2 = self._request(
                "POST",
                "/interviews/int-1/questions/q-2/answer",
                json={"answer": "We used idempotent writes, Redis caching, and database transactions."},
            )
            self.assertEqual(r2.status_code, 200)
            body2 = r2.json()
            self.assertEqual(body2["interview_status"], "completed")
            self.assertEqual(body2["answered_count"], 2)
            self.assertIsNotNone(body2["summary"])
            self.assertAlmostEqual(body2["overall_score"], 8.33, places=2)

            # 4. History endpoint lists completed interview with final score & completed_at
            r_list = self._request("GET", "/interviews")
            self.assertEqual(r_list.status_code, 200)
            items = r_list.json()
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["status"], "completed")
            self.assertEqual(items[0]["answered_count"], 2)
            self.assertIsNotNone(items[0]["completed_at"])

            # 5. Reopening /interviews/int-1 returns full review report with summary
            r_detail = self._request("GET", "/interviews/int-1")
            self.assertEqual(r_detail.status_code, 200)
            detail = r_detail.json()
            self.assertEqual(detail["status"], "completed")
            self.assertIsNotNone(detail["summary"])
            self.assertEqual(len(detail["questions"]), 2)
            self.assertIsNotNone(detail["questions"][0]["feedback_detail"]["sample_answer"])

    def test_finish_early_with_summary_fallback(self):
        with (
            patch("routers.interviews.get_user_supabase_client", return_value=self.fake_sb),
            patch("routers.interviews.evaluate_answer", return_value=SAMPLE_EVAL),
            patch(
                "services.gemini_service.genai.Client",
                side_effect=RuntimeError("Simulated Gemini timeout on summary"),
            ),
        ):
            # Finishing with 0 answered questions -> 400
            r_empty = self._request("POST", "/interviews/int-1/finish")
            self.assertEqual(r_empty.status_code, 400)

            # Answer Q1 then click Finish -> succeeds with deterministic fallback summary
            self._request(
                "POST",
                "/interviews/int-1/questions/q-1/answer",
                json={"answer": "Detailed explanation of Enterprise AI Operations Copilot."},
            )
            r_fin = self._request("POST", "/interviews/int-1/finish")
            self.assertEqual(r_fin.status_code, 200)
            fin = r_fin.json()
            self.assertEqual(fin["status"], "completed")
            self.assertEqual(fin["summary"]["answered_count"], 1)
            self.assertTrue(len(fin["summary"]["top_strengths"]) >= 1)

    def test_error_paths_validation_quota_and_auth(self):
        with (
            patch("routers.interviews.get_user_supabase_client", return_value=self.fake_sb),
            patch(
                "routers.interviews.evaluate_answer",
                side_effect=GeminiServiceError("Gemini API quota reached.", status_code=429),
            ),
        ):
            # Too-short answer -> 422
            r_short = self._request(
                "POST",
                "/interviews/int-1/questions/q-1/answer",
                json={"answer": "hi"},
            )
            self.assertEqual(r_short.status_code, 422)

            # Gemini quota error -> 429 and question stays unanswered
            r_quota = self._request(
                "POST",
                "/interviews/int-1/questions/q-1/answer",
                json={"answer": "This is a valid length answer that hits a Gemini 429 error."},
            )
            self.assertEqual(r_quota.status_code, 429)
            self.assertIsNone(self.db["interview_questions"][0]["answered_at"])

        # Missing auth token -> 401
        main.app.dependency_overrides.clear()
        r_unauth = self._request("GET", "/interviews")
        self.assertEqual(r_unauth.status_code, 401)

    def test_gemini_timeout_and_busy_mapping(self):
        from services.gemini_service import _handle_gemini_exception

        # Timeout -> 504
        err_timeout = _handle_gemini_exception(httpx.ReadTimeout("timed out"))
        self.assertEqual(err_timeout.status_code, 504)

        # High demand / 503 -> 503
        err_busy = _handle_gemini_exception(RuntimeError("503 UNAVAILABLE high demand"))
        self.assertEqual(err_busy.status_code, 503)

        # Endpoint returns 504 on Gemini timeout without locking the question
        with (
            patch("routers.interviews.get_user_supabase_client", return_value=self.fake_sb),
            patch(
                "routers.interviews.evaluate_answer",
                side_effect=GeminiServiceError("Gemini timed out.", status_code=504),
            ),
        ):
            r_timeout = self._request(
                "POST",
                "/interviews/int-1/questions/q-1/answer",
                json={"answer": "Valid answer that hits a Gemini timeout."},
            )
            self.assertEqual(r_timeout.status_code, 504)
            self.assertIsNone(self.db["interview_questions"][0]["answered_at"])

    def test_retry_and_fallback_model_on_504(self):
        from services.gemini_service import evaluate_answer

        calls: list[str] = []

        class FakeModels:
            def generate_content(self, *, model, contents, config):
                calls.append(model)
                # Primary model fails twice with 504 -> triggers fallback model
                if model == "gemini-3.6-flash":
                    raise httpx.ReadTimeout("504 DEADLINE_EXCEEDED")

                class FakeResp:
                    text = SAMPLE_EVAL.model_dump_json()

                return FakeResp()

        class FakeClient:
            models = FakeModels()

        with (
            patch("services.gemini_service._get_gemini_client", return_value=FakeClient()),
            patch("services.gemini_service.time.sleep", return_value=None),
            patch.object(main.settings, "gemini_model", "gemini-3.6-flash"),
            patch.object(main.settings, "gemini_fallback_model", "gemini-3.5-flash-lite"),
        ):
            result = evaluate_answer(
                role="Backend Python Developer",
                resume_text="Built FastAPI services.",
                question_text="Explain your API design.",
                user_answer="I used FastAPI with Pydantic validation and Supabase RLS.",
            )
            self.assertEqual(result.relevance_score, 9)
            # 2 attempts on primary (initial + 1 retry), then 1 on fallback
            self.assertEqual(calls, ["gemini-3.6-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"])


if __name__ == "__main__":
    unittest.main()
