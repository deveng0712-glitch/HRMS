const THEME_STORAGE_KEY = 'hrms_theme';

export const getStoredTheme = () => (
  localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
);

export const applyTheme = (theme) => {
  const selectedTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = selectedTheme;
  localStorage.setItem(THEME_STORAGE_KEY, selectedTheme);
  return selectedTheme;
};
