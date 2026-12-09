/** Shared boundary for confirmed administrative actions and read-only inspection. */
export type AdminAction = (task: () => Promise<unknown>, success: string, refresh?: boolean, target?: string) => Promise<void>;
