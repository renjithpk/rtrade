declare module 'react-select' {
  export type GroupBase<T = any> = any;
  export type MenuPlacement = 'auto' | 'bottom' | 'top';
  export type StylesConfig<Option = any, IsMulti extends boolean = false, Group extends GroupBase = GroupBase> = any;
  const Select: any;
  export default Select;
}

declare module 'react-select/async' {
  const AsyncSelect: any;
  export default AsyncSelect;
}
