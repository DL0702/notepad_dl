// 数据库连接管理（MySQL v1）：主进程持连接池，渲染层经 IPC 调用。
// 元数据查询一律参数绑定；用户编写的业务 SQL 由调用方原样下发（SQL 客户端本质），本模块不做字符串拼接。
const { ipcMain } = require('electron')
const mysql = require('mysql2/promise')

const pools = new Map()   // connId -> { pool, cfg }
function makePool(cfg) {
  return mysql.createPool({
    host: cfg.host,
    port: Number(cfg.port) || 3306,
    user: cfg.user,
    password: cfg.password || '',
    database: cfg.database || undefined,
    waitForConnections: true,
    connectionLimit: 4,
    connectTimeout: 8000,
    multipleStatements: false,
    dateStrings: true
  })
}

async function closePool(connId) {
  const e = pools.get(connId)
  if (!e) return
  pools.delete(connId)
  try { await e.pool.end() } catch {}
}

function fieldsOf(fields) {
  return (Array.isArray(fields) ? fields : []).map(f => f.name)
}

function registerDbIpc(settings, persistSettings) {
  // 测试连接（不落池）
  ipcMain.handle('db:test', async (_e, cfg) => {
    let conn
    try {
      conn = await mysql.createConnection({
        host: cfg.host, port: Number(cfg.port) || 3306, user: cfg.user,
        password: cfg.password || '', database: cfg.database || undefined,
        connectTimeout: 8000, dateStrings: true
      })
      await conn.ping()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errMessage(err) }
    } finally {
      try { if (conn) await conn.end() } catch {}
    }
  })

  // 连接（建立池并激活）
  ipcMain.handle('db:connect', async (_e, cfg) => {
    try {
      const connId = cfg.id
      await closePool(connId)
      const pool = makePool(cfg)
      const conn = await pool.getConnection()
      await conn.ping()
      conn.release()
      pools.set(connId, { pool, cfg })
      return { ok: true, connId }
    } catch (err) {
      return { ok: false, error: errMessage(err) }
    }
  })

  // 执行单条 SQL（结果不截断；列头在 promise 解构的第二个元素 fields 上）
  ipcMain.handle('db:query', async (_e, { connId, sql }) => {
    const e = pools.get(connId)
    if (!e) return { error: '连接未激活' }
    const t0 = Date.now()
    try {
      const [result, fields] = await e.pool.query(sql)
      if (Array.isArray(result) && Array.isArray(result[0])) {
        // 多结果集（CALL 等）：取第一个
        const first = result[0]
        return { kind: 'rows', fields: fieldsOf(Array.isArray(fields) ? fields[0] : null), rows: first, rowCount: first.length, elapsed: Date.now() - t0 }
      }
      if (Array.isArray(result)) {
        return {
          kind: 'rows',
          fields: fieldsOf(fields),
          rows: result, rowCount: result.length, elapsed: Date.now() - t0
        }
      }
      return { kind: 'ok', affectedRows: result.affectedRows, insertId: result.insertId, elapsed: Date.now() - t0 }
    } catch (err) {
      return { error: errMessage(err), elapsed: Date.now() - t0 }
    }
  })

  // 列出表（参数绑定）
  ipcMain.handle('db:tables', async (_e, { connId }) => {
    const e = pools.get(connId)
    if (!e) return { error: '连接未激活' }
    try {
      const [rows] = await e.pool.query(
        'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name',
        [e.cfg.database]
      )
      return { ok: true, tables: rows.map(r => r.name || r.TABLE_NAME) }
    } catch (err) {
      return { error: errMessage(err) }
    }
  })

  // 列出某表的列名（参数绑定；供自动补全按需拉取）
  ipcMain.handle('db:columns', async (_e, { connId, table }) => {
    const e = pools.get(connId)
    if (!e) return { error: '连接未激活' }
    if (!e.cfg.database) return { error: '连接未指定数据库' }
    try {
      const [rows] = await e.pool.query(
        'SELECT column_name AS name FROM information_schema.columns WHERE table_schema = ? AND table_name = ? ORDER BY ordinal_position',
        [e.cfg.database, String(table)]
      )
      return { ok: true, columns: rows.map(r => r.name || r.COLUMN_NAME) }
    } catch (err) {
      return { error: errMessage(err) }
    }
  })

  // 断开
  ipcMain.handle('db:disconnect', async (_e, { connId }) => {
    await closePool(connId)
    return { ok: true }
  })

  // 应用退出时清理全部连接
  async function closeAll() {
    for (const id of [...pools.keys()]) await closePool(id)
  }
  return { closeAll }
}

function errMessage(err) {
  const m = String((err && err.message) || err)
  return m.split('\n')[0]
}

module.exports = { registerDbIpc }
