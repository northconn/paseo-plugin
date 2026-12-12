// Structured plugin logs: one JSON object per line on stdout (Paseo keeps them in the plugin log).
// Callers pass identifiers, hashes and lengths only; never instructions, environment values or
// credentials.

export type LogFields = Record<string, string | number | boolean | null | readonly unknown[] | Record<string, unknown>>;

export type Logger = (event: string, fields?: LogFields, level?: "info" | "error") => void;

export function createLogger(write: (line: string) => void = (line) => console.log(line)): Logger {
  return (event, fields = {}, level = "info") => {
    write(JSON.stringify({ plugin: "northconn", level, event, ...fields }));
  };
}
