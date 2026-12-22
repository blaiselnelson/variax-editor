/** Dark unless the user chose light. index.html applies the saved choice before anything is drawn. */
const KEY = "variax-editor-theme";

export function setUpThemeSwitch(button: HTMLButtonElement): void {
  const page = document.documentElement;
  const isLight = () => page.dataset.theme === "light";
  const label = () => (button.textContent = isLight() ? "Dark mode" : "Light mode");
  button.addEventListener("click", () => {
    page.dataset.theme = isLight() ? "dark" : "light";
    label();
    try {
      localStorage.setItem(KEY, page.dataset.theme);
    } catch {
      // The browser refuses storage: the choice lasts until the page closes.
    }
  });
  label();
}
