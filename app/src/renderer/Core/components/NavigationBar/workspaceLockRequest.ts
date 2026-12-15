export type WorkspaceLockRequest = {
  id: string
  name: string
  mode: 'open' | 'reset' | 'manage'
  url?: string
}
