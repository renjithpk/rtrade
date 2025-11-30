declare module '@rjsf/core' {
  import * as React from 'react';
  export interface IChangeEvent<T = unknown> { formData: T; errors?: unknown[]; }
  export interface FormProps<T = unknown> {
    schema: unknown;
    uiSchema?: unknown;
    formData?: T;
    validator?: unknown;
  onChange?: (e: IChangeEvent<T>) => void;
    onSubmit?: (e: IChangeEvent<T>) => void;
    onError?: (errors: unknown) => void;
    children?: React.ReactNode;
  }
  const Form: React.ComponentType<FormProps<unknown>>;
  export default Form;
  export { IChangeEvent };
}

declare module '@rjsf/validator-ajv8' {
  const validator: unknown;
  export default validator;
}
