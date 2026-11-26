/** What the engine needs from a logger; `main` hands it the program's own (ADR-017). */
export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
