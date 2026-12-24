import "./globals.css";
import ScreenSaver from "@/components/screen-saver/ScreenSaver";
import { AuthProvider } from "./providers/AuthProvider";
import { ThemeProvider } from "./providers/ThemeProvider";
import { UI_THEME_INIT_SCRIPT } from "@/lib/theme";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "ABASA",
  description: "Landing page test",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: UI_THEME_INIT_SCRIPT }}
        />
      </head>
      <body>
        <ThemeProvider>
          <AuthProvider>
            {children}
            <ScreenSaver />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
