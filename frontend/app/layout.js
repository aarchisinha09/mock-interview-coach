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
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#05070d] text-[#f8fafc] antialiased selection:bg-[#3b82f6]/30 selection:text-[#f8fafc]">
        {children}
      </body>
    </html>
  );
}
