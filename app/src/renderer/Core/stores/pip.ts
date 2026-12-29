import { writable } from 'svelte/store'

export const pipViewIdStore = writable<string | null>(null)
