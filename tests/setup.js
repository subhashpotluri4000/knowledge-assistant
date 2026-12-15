import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'
import { handlers, resetDb } from './mocks/fakeSupabase'

export const server = setupServer(...handlers)

// Any request we did not expect fails the test loudly (ECC: "silent passes are worse than red").
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => { resetDb(); globalThis.localStorage?.clear(); globalThis.history?.replaceState({}, '', '/') })
afterEach(() => { cleanup(); server.resetHandlers() })
afterAll(() => server.close())
