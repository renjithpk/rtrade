import type { TableParameter } from "./types";

// Extract parameters from JSON schema for the table
export function extractTableParameters(
  paramsSchema: Record<string, unknown> | undefined,
  defaultParams: Record<string, unknown> | undefined
): TableParameter[] {
  if (!paramsSchema || !defaultParams) {
    return [];
  }

  const properties = (paramsSchema as any).properties as Record<string, any>;
  if (!properties) {
    return [];
  }

  const parameters: TableParameter[] = [];

  for (const [key, schema] of Object.entries(properties)) {
    const defaultValue = defaultParams[key];
    if (defaultValue === undefined) {
      continue; // Skip parameters without defaults
    }

    const type = schema.type as string;
    const description = schema.description as string;
    const title = schema.title as string || key;

    // Schema constraints
    const min = typeof schema.minimum === 'number' ? schema.minimum : undefined;
    const max = typeof schema.maximum === 'number' ? schema.maximum : undefined;
    const step = typeof schema.multipleOf === 'number' ? schema.multipleOf : undefined;

    // For now, only support numeric parameters for sweeping
    if (type === 'number' || type === 'integer') {
      const numValue = defaultValue as number;
      parameters.push({
        path: key,
        label: title,
        type: 'number',
        defaultValue: numValue,
        description,
        min,
        max,
        step,
        sweepMin: numValue,
        sweepMax: numValue,
        sweepStep: step || 1,
        isSweeping: false,
      });
    } else {
      // Non-numeric parameters - readonly
      parameters.push({
        path: key,
        label: title,
        type: type as 'string' | 'boolean' | 'object',
        defaultValue,
        description,
        sweepMin: 0, // Not used for non-numeric
        sweepMax: 0, // Not used for non-numeric
        sweepStep: 0, // Not used for non-numeric
        isSweeping: false,
      });
    }
  }

  return parameters;
}

// Calculate combinations from table parameters
export function calculateTableCombinations(tableParameters: TableParameter[]): number {
  let combinations = 1;

  for (const param of tableParameters) {
    if (param.type !== 'number' || !param.isSweeping) {
      continue; // Only numeric sweeping parameters contribute to combinations
    }

    if (param.sweepMin === param.sweepMax) {
      continue; // Fixed value
    }

    if (param.sweepStep <= 0) {
      continue; // Invalid step
    }

    const range = param.sweepMax - param.sweepMin;
    const steps = Math.floor(range / param.sweepStep) + 1;
    combinations *= Math.max(1, steps);
  }

  return combinations;
}

// Generate all parameter combinations from table parameters
export function generateParameterCombinations(tableParameters: TableParameter[]): Array<Record<string, unknown>> {
  const sweepingParams = tableParameters.filter(
    param => param.type === 'number' && param.isSweeping && param.sweepMin !== param.sweepMax
  );

  if (sweepingParams.length === 0) {
    // No sweeping parameters, return a single combination with defaults
    const params: Record<string, unknown> = {};
    for (const param of tableParameters) {
      params[param.path] = param.defaultValue;
    }
    return [params];
  }

  // Generate all combinations
  const combinations: Array<Record<string, unknown>> = [];

  function generate(current: Record<string, unknown>, index: number): void {
    if (index >= sweepingParams.length) {
      // Add all parameters (sweeping + fixed)
      const fullParams = { ...current };
      for (const param of tableParameters) {
        if (!(param.path in fullParams)) {
          fullParams[param.path] = param.defaultValue;
        }
      }
      combinations.push(fullParams);
      return;
    }

    const param = sweepingParams[index];
    const start = param.sweepMin;
    const end = param.sweepMax;
    const step = param.sweepStep;

    for (let value = start; value <= end; value += step) {
      current[param.path] = value;
      generate(current, index + 1);
    }
  }

  generate({}, 0);
  return combinations;
}