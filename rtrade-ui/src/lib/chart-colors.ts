// Utility functions for resolving CSS variables to actual color values
// Lightweight Charts can't parse CSS custom properties, so we need to resolve them

/**
 * Resolves CSS custom property to actual color value
 * @param cssVar CSS variable like 'var(--primary)' or direct color value
 * @returns Resolved color value or fallback
 */
export function resolveCSSColor(cssVar: string, fallback: string = '#000000'): string {
  // If it's already a direct color value, return it
  if (!cssVar.startsWith('var(')) {
    return cssVar;
  }

  // Extract variable name from var(--variable-name)
  const match = cssVar.match(/var\(\s*([^,)]+)\s*(?:,\s*([^)]+))?\s*\)/);
  if (!match) {
    return fallback;
  }

  const [, varName, varFallback] = match;
  
  // Try to get computed value from document root
  if (typeof document !== 'undefined') {
    const computedValue = getComputedStyle(document.documentElement)
      .getPropertyValue(varName)
      .trim();
    
    if (computedValue) {
      return computedValue;
    }
  }

  // Return CSS fallback if provided, otherwise our fallback
  return varFallback?.trim() || fallback;
}

/**
 * Theme-aware color resolver for chart components
 * Provides fallback colors for common CSS variables
 */
export const chartColorResolver = {
  // Background colors
  background: (cssVar: string): string => resolveCSSColor(cssVar, '#ffffff'),
  backgroundSecondary: (cssVar: string): string => resolveCSSColor(cssVar, '#f8f9fa'),
  
  // Text colors
  text: (cssVar: string): string => resolveCSSColor(cssVar, '#212529'),
  textSecondary: (cssVar: string): string => resolveCSSColor(cssVar, '#6c757d'),
  textMuted: (cssVar: string): string => resolveCSSColor(cssVar, '#9ca3af'),
  
  // Border and grid colors
  border: (cssVar: string): string => resolveCSSColor(cssVar, '#e9ecef'),
  borderLight: (cssVar: string): string => resolveCSSColor(cssVar, '#f1f3f4'),
  
  // Brand colors
  primary: (cssVar: string): string => resolveCSSColor(cssVar, '#0066cc'),
  success: (cssVar: string): string => resolveCSSColor(cssVar, '#28a745'),
  error: (cssVar: string): string => resolveCSSColor(cssVar, '#dc3545'),
  warning: (cssVar: string): string => resolveCSSColor(cssVar, '#ffc107'),
};

/**
 * Predefined chart color scheme for consistent theming
 */
export const getChartColors = () => ({
  backgroundColor: chartColorResolver.background('var(--bg)'),
  backgroundSecondary: chartColorResolver.backgroundSecondary('var(--bg-secondary)'),
  textColor: chartColorResolver.text('var(--text)'),
  textSecondary: chartColorResolver.textSecondary('var(--text-secondary)'),
  gridColor: chartColorResolver.border('var(--border)'),
  primaryColor: chartColorResolver.primary('var(--primary)'),
  successColor: chartColorResolver.success('var(--success)'),
  errorColor: chartColorResolver.error('var(--error)'),
});