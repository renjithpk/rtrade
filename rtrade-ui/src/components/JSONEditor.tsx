import React from 'react';
import Editor from 'react-simple-code-editor';
import { highlight, languages } from 'prismjs';
import 'prismjs/components/prism-json';
import 'prismjs/themes/prism.css';
import styles from './JSONEditor.module.css';

interface JSONEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function JSONEditor({ value, onChange, placeholder = '{}' }: JSONEditorProps) {
  const [hasError, setHasError] = React.useState(false);

  const handleChange = (newValue: string) => {
    onChange(newValue);

    // Validate JSON
    if (newValue.trim() === '') {
      setHasError(false);
      return;
    }

    try {
      JSON.parse(newValue);
      setHasError(false);
    } catch {
      setHasError(true);
    }
  };

  return (
    <div className={`${styles.editor} ${hasError ? styles.error : ''}`}>
      <Editor
        value={value}
        onValueChange={handleChange}
        highlight={(code) => highlight(code, languages.json, 'json')}
        padding={8}
        placeholder={placeholder}
        style={{
          fontFamily: '"Fira Code", "Fira Mono", monospace',
          fontSize: 14,
          height: '100%',
          backgroundColor: 'transparent',
          border: 'none',
          outline: 'none',
          color: 'inherit',
        }}
      />
    </div>
  );
}