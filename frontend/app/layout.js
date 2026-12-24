import "./globals.css";

export const metadata = {
  title: "AI Mock Interview Coach",
  description: "Practice interviews tailored to your resume with AI feedback.",
};

/**
 * Root layout: wraps every page in the app with basic HTML structure and Tailwind CSS.
 */
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
