import App from "./App";
import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";

// The app on its own address: the theme, who is signed in, and the pages. main.jsx loads
// this file only there, so a business's own website never downloads it.
export default function AppRoot() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ThemeProvider>
  );
}
