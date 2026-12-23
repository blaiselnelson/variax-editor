/** Dark unless the user chose light. index.html applies the choice from localStorage before anything is drawn. */
import type { Texts } from "./storage";

export const THEME_KEY = "variax-editor-theme";

/** Returns a function that shows the saved choice, for when localStorage didn't have it. */
export function setUpThemeSwitch(button: HTMLButtonElement, texts: Texts): () => void {
  const page = document.documentElement;
  const isLight = () => page.dataset.theme === "light";
  const show = (theme: string) => {
    page.dataset.theme = theme;
    button.textContent = isLight() ? "Dark mode" : "Light mode";
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // The browser refuses storage: the page may start with a dark flash.
    }
  };
  button.addEventListener("click", () => {
    show(isLight() ? "dark" : "light");
    texts.set(THEME_KEY, page.dataset.theme!);
  });
  button.textContent = isLight() ? "Dark mode" : "Light mode";
  return () => {
    const saved = texts.get(THEME_KEY);
    if (saved) show(saved);
  };
}
