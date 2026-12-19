import { createTheme, type CSSVariablesResolver } from "@mantine/core";

export const theme = createTheme({
    fontFamily: 'var(--font-poppins)', // Use the Poppins font via CSS variable
    colors: {
      dark: [
        '#d5d7e0', // dark[0] - Lightest shade (text, primary highlights)
        '#acaebf', // dark[1] - Slightly darker (secondary text, subtle highlights)
        '#8c8fa3', // dark[2] - Tertiary text, muted labels
        '#666980', // dark[3] - Disabled elements, borders
        '#ffffff1f', // dark[4] - Input borders, subtle backgrounds
        '#34354a', // dark[5] - Card backgrounds, default component background
        '#000', // dark[6] - Sidebar backgrounds, hover backgrounds
        '#111111', // dark[7] - Navbar, deeper backgrounds -- main bg
        '#0c0d21', // dark[8] - Main background (body, main layout background)
        '#01010a', // dark[9] - Deepest areas, footers, modal backdrops
      ],
      
    },
    // Override background for dark mode
    // Light scheme: shade 6 fails WCAG AA under white text (3.6:1); shade 8 gives 5:1.
    primaryShade: { light: 8, dark: 8 },
  });

/**
 * Light-scheme contrast fixes Mantine's defaults miss (WCAG 1.4.3, 4.5:1):
 * dimmed text is gray-6 (3.3:1 on white) and a light-variant label is 4.5:1 at best.
 */
export const cssVariablesResolver: CSSVariablesResolver = (current) => ({
  variables: {},
  light: {
    "--mantine-color-dimmed": "var(--mantine-color-gray-7)",
    // Every colour, not only the primary: a red "Delete" light button failed at 3.6:1.
    ...Object.fromEntries(Object.keys(current.colors).map((name) => [`--mantine-color-${name}-light-color`, `var(--mantine-color-${name}-9)`])),
  },
  dark: {},
});