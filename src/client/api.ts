/**
 * The Client's only channel to the Host: the owner-admitted HTTP route.
 * No Client code touches a Host service directly (architecture §3.2).
 *
 * The route can legitimately answer with a non-2xx status (401/403 while the
 * owner gate rejects, 404 while the plugin is not mounted) or with an empty
 * body (a proxy, a crash, a route that never registered). This module never
 * throws on those: it returns `{ ok: false, error }` so the panel's error
 * banner can show a readable reason instead of an unhandled
 * `Unexpected end of JSON input`.
 *
 * @module dsh-evolve/client/api
 */

/** The route the Host registers. */
export const API_PATH = '/dsh-evolve/api'

/** One API envelope. */
export interface ApiResult {
  ok: boolean
  error?: string
  [key: string]: unknown
}

/** Build the route URL, preserving any base path the app is served under. */
function apiUrl(path: string): string {
  try {
    const base = new URL('.', window.location.href)
    return new URL(path.slice(1), base).toString()
  } catch {
    return path
  }
}

/** A readable reason for a response that carried no usable JSON body. */
function statusError(status: number, statusText: string): string {
  if (status === 401 || status === 403) return `需要所有者权限（HTTP ${status}）`
  if (status === 404) return '插件未激活或路由未注册（HTTP 404）'
  if (status === 0) return '无法连接 Host（网络错误）'
  const suffix = statusText.trim().length > 0 ? ` ${statusText.trim()}` : ''
  return `请求失败（HTTP ${status}${suffix}）`
}

/**
 * Read one response as an API envelope.
 *
 * A JSON body is parsed when there is one; anything else — an empty body, a
 * non-JSON body, a non-2xx status — becomes `{ ok: false, error }` rather than
 * a thrown `SyntaxError`.
 * @param response - the fetch response.
 * @returns the parsed envelope, or a failure envelope.
 */
async function readResult(response: Response): Promise<ApiResult> {
  let text = ''
  try {
    text = await response.text()
  } catch {
    text = ''
  }
  const trimmed = text.trim()
  if (trimmed.length > 0) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ApiResult
      }
      return { ok: true, data: parsed }
    } catch {
      // Not JSON: fall through to the status-based reason.
    }
  }
  if (!response.ok) return { ok: false, error: statusError(response.status, response.statusText) }
  return { ok: false, error: '响应为空，插件可能未正常工作' }
}

/** Run one request, turning a network failure into a failure envelope. */
async function request(url: string, init: RequestInit): Promise<ApiResult> {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    return { ok: false, error: `无法连接 Host：${error instanceof Error ? error.message : String(error)}` }
  }
  return readResult(response)
}

/** GET one view. */
export async function apiGet(op: string, params: Record<string, string> = {}): Promise<ApiResult> {
  const query = new URLSearchParams({ op, ...params })
  return request(`${apiUrl(API_PATH)}?${query.toString()}`, {
    cache: 'no-store',
    credentials: 'same-origin',
  })
}

/** POST one operation. */
export async function apiPost(op: string, body: Record<string, unknown> = {}): Promise<ApiResult> {
  return request(apiUrl(API_PATH), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op, ...body }),
  })
}
