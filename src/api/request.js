import axios from 'axios'

const TOKEN_KEY = 'authToken'
const USER_KEY = 'authUser'

export const http = axios.create({
  // 生产构建时传空字符串，走同源相对路径（由 Nginx 反向代理到后端），换域名/IP 都不用重新打包
  baseURL: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8081',
  timeout: 30000
})

http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

http.interceptors.response.use((response) => {
  const rotatedToken = response.headers.authorization
  if (rotatedToken) localStorage.setItem(TOKEN_KEY, rotatedToken.replace(/^Bearer\s+/i, ''))
  return response
}, (error) => {
  if (error.response?.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    window.dispatchEvent(new CustomEvent('auth-expired'))
  }
  return Promise.reject(error)
})

export function unwrapResult(response) {
  const result = response.data
  if (result?.code !== 1) {
    // 业务失败时后端返回的是 HTTP 200 + code:0，axios 不会走 reject 分支。
    // 把 result 挂回 error.response.data 上，页面里统一的
    // `err.response?.data?.msg` 才能拿到后端真正的中文提示，
    // 而不是退化成"上传失败""删除失败"这种没信息量的兜底文案。
    const error = new Error(result?.msg || '请求失败')
    error.response = { status: 200, data: result }
    throw error
  }
  return result.data
}

export function saveAuth(user) {
  localStorage.setItem(TOKEN_KEY, user.token)
  localStorage.setItem(USER_KEY, JSON.stringify({ id: user.id, username: user.username }))
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

export function readAuthUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null')
  } catch {
    return null
  }
}

export const userApi = {
  login: (credentials) => http.post('/login', credentials),
  register: (credentials) => http.post('/register', credentials)
}
