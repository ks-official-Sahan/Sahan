"use client";

import { ThemeProvider as NextThemesProvider, useTheme, type ThemeProviderProps } from "next-themes";
import { useSyncExternalStore } from "react";

// next-themes injects an inline script that sets the theme class before paint.
// React 19 warns when a client render meets an executable <script>; the server
// copy has already run by then (the element carries suppressHydrationWarning),
// so on the client it is rendered inert.
const clientScriptProps = typeof window === "undefined" ? undefined : ({ type: "application/json" } as const);

type BarColors = { light: string; dark: string };

const subscribeNever = () => () => {};

// The phone's status bar matches the theme on screen. Not two media-scoped tags:
// the site's theme is a class the visitor picks, not the system setting.
function ThemeColor({ colors, initial }: { colors: BarColors; initial?: string }) {
  const { resolvedTheme } = useTheme();
  // false during SSR and hydration, true afterwards (the theme is unknown on the server).
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const theme = mounted ? resolvedTheme : initial;
  return <meta name="theme-color" content={theme === "dark" ? colors.dark : colors.light} />;
}

/** `barColors`: the page background per theme, for the browser's own bars. */
export function ThemeProvider({ children, barColors, ...props }: ThemeProviderProps & { barColors: BarColors }) {
  return (
    <NextThemesProvider scriptProps={clientScriptProps} {...props}>
      <ThemeColor colors={barColors} initial={props.defaultTheme} />
      {children}
    </NextThemesProvider>
  );
}
