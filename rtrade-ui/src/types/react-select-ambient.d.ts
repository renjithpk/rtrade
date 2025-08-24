declare module 'react-select' {
  export type GroupBase<T = unknown> = T extends unknown ? { label: string; options: T[] } : never;
  export type MenuPlacement = 'auto' | 'bottom' | 'top';
  export type StylesConfig = Record<string, unknown>;
  const Select: React.ComponentType<Record<string, unknown>>;
  export default Select;
}

declare module 'react-select/async' {
  const AsyncSelect: React.ComponentType<Record<string, unknown>>;
  export default AsyncSelect;
}
