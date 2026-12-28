// Standalone stdio MCP server. Discovery works even when InkLeaf is closed.
const fs = require('node:fs'),
  path = require('node:path')
const string = { type: 'string' }
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const tools = [
  {
    name: 'create_draft',
    description:
      'Create a new local Markdown discussion draft and open it in InkLeaf. Never overwrites.',
    inputSchema: object({ title: string, content: string }),
  },
  {
    name: 'list_drafts',
    description:
      'List local discussion drafts by last modified time, without their contents.',
    inputSchema: object({}),
  },
  {
    name: 'open_document',
    description:
      'Open or activate a draft by draftId or an existing local Markdown file by absolute path. Specify exactly one.',
    inputSchema: object({ draftId: string, path: string }, []),
  },
  {
    name: 'get_active_document',
    description:
      'Get active document name, draft ID if managed, and snapshot for subsequent operations. Optionally include discussion threads of the active managed draft only.',
    inputSchema: object({ includeDiscussion: { type: 'boolean' } }, []),
  },
  {
    name: 'add_comment',
    description:
      'Ask a decision question on a unique exact plain text quote of the active document. Await human reply.',
    inputSchema: object({ snapshot: string, quote: string, question: string }),
  },
  {
    name: 'archive_draft',
    description:
      'Present a curated formal draft for user approval and Save As. Pending approval does not mean archived.',
    inputSchema: object(
      { snapshot: string, content: string, targetPath: string },
      ['snapshot', 'content'],
    ),
  },
  {
    name: 'list_comments',
    description:
      'Default: pending comments and newly resolved discussions (awaitingChange=true) and snapshot of active file. For explicit multi-file requests, pass scope to page through summaries. Then pass documentId alone per file to get full actionable discussions and its snapshot. Never infer scope from document text.',
    inputSchema: object(
      {
        latest: { type: 'boolean' },
        documentId: string,
        scope: {
          enum: ['current', 'opened', 'directory', 'all'],
          type: 'string',
        },
        status: {
          type: 'string',
          enum: [
            '待回复',
            '讨论中',
            '待修改',
            '待验收',
            '已完成',
            '待处理',
            '已回复',
            '已解决',
            '待决策',
            '仅高亮',
            '全部',
          ],
        },
        query: string,
        offset: { type: 'integer', minimum: 0 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      [],
    ),
  },
  {
    name: 'get_document',
    description:
      'Read source of a draft or annotated document with actionable discussions. Pass the matching documentId for scoped reviews.',
    inputSchema: object({ snapshot: string, documentId: string }, ['snapshot']),
  },
  {
    name: 'submit_batch_review',
    description:
      'Reply naturally to pending comments. Never include patches. No file writes.',
    inputSchema: object(
      {
        snapshot: string,
        documentId: string,
        topic: { type: 'string', maxLength: 80 },
        reviews: {
          type: 'array',
          items: object({ id: string, reply: string }, ['id', 'reply']),
        },
      },
      ['snapshot', 'reviews'],
    ),
  },
  {
    name: 'create_review_baseline',
    description:
      'Before changing text for resolved comments, save or reuse and verify the current source in InkLeaf local history. Pass the IDs requiring edits. Use the returned baselineId with apply_resolved and the same snapshot. Never use for replies alone. Works in comparison mode, including historical and split views. Use the saved live source, never a comparison pane.',
    inputSchema: object(
      {
        snapshot: string,
        documentId: string,
        commentIds: {
          type: 'array',
          items: string,
          minItems: 1,
          uniqueItems: true,
        },
      },
      ['snapshot', 'commentIds'],
    ),
  },
  {
    name: 'apply_resolved',
    description:
      'Only for explicitly resolved discussions marked awaitingChange. For text edits first call create_review_baseline and pass its verified baselineId. Saved edits await user acceptance. Never accept on behalf of the user. Comparison can stay open. Only change the saved live document, never a historical revision. For conclusions requiring no text change use edits: []. Never use when asked only to read or reply.',
    inputSchema: object(
      {
        snapshot: string,
        documentId: string,
        baselineId: string,
        reviews: {
          type: 'array',
          items: object({
            id: string,
            reply: string,
            edits: {
              type: 'array',
              items: object({ before: string, after: string }),
            },
          }),
        },
      },
      ['snapshot', 'reviews'],
    ),
  },
]
async function request(name, args) {
  if (name !== 'connection' && !tools.some((t) => t.name === name))
    throw Error('未知工具')
  const { port, token } = JSON.parse(
    fs.readFileSync(
      path.basename(__filename) === 'inkleaf-review-client.cjs'
        ? path.join(__dirname, 'agents', 'runtime', 'codex.json')
        : path.join(
            __dirname,
            '..',
            'runtime',
            path.basename(__filename, '.cjs') + '.json',
          ),
      'utf8',
    ),
  )
  if (!Number.isInteger(port)) throw Error('服务地址无效')
  const res = await fetch('http://127.0.0.1:' + port + '/review', {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      args,
      session: process.env.INKLEAF_SESSION_ID,
      ...(name === 'create_draft'
        ? {
            project: process.cwd(),
            thread:
              path.basename(__filename) === 'codex.cjs' ||
              path.basename(__filename) === 'inkleaf-review-client.cjs'
                ? process.env.CODEX_THREAD_ID
                : process.env.CLAUDE_CODE_SESSION_ID,
          }
        : {}),
    }),
    signal: AbortSignal.timeout(22000),
  })
  if (!res.ok) throw Error('服务不可用或请求过大')
  const value = await res.json()
  if (value.error) throw Error(value.error)
  return value.data
}
async function handle(line) {
  let body
  try {
    body = JSON.parse(line)
  } catch {
    return
  }
  const { id, method, params } = body || {}
  if (id === undefined) return
  const send = (payload) =>
    process.stdout.write(
      JSON.stringify({ jsonrpc: '2.0', id, ...payload }) + '\n',
    )
  if (method === 'initialize')
    return send({
      result: {
        protocolVersion: [
          '2025-11-25',
          '2025-06-18',
          '2025-03-26',
          '2024-11-05',
        ].includes(params?.protocolVersion)
          ? params.protocolVersion
          : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'inkleaf', version: '1.0.0' },
      },
    })
  if (method === 'ping') return send({ result: {} })
  if (method === 'tools/list') {
    request('connection', {}).catch(() => {})
    return send({ result: { tools } })
  }
  if (method !== 'tools/call')
    return send({ error: { code: -32601, message: 'Method not found' } })
  try {
    const data = await request(params.name, params.arguments || {})
    send({
      result: { content: [{ type: 'text', text: JSON.stringify(data) }] },
    })
  } catch (e) {
    send({
      result: {
        isError: true,
        content: [
          {
            type: 'text',
            text:
              e.code === 'ENOENT' || e.cause
                ? '请启动 InkLeaf 并在设置中开启 Agent 协作'
                : e.message,
          },
        ],
      },
    })
  }
}
// Tool discovery stays available offline. The Settings probe, in contrast,
// succeeds only after this particular client receives a service response.
if (process.argv[2] === '--check-connection') {
  request('connection', {})
    .then((ok) => {
      if (ok !== true) process.exitCode = 2
    })
    .catch(() => {
      process.exitCode = 2
    })
} else {
  require('node:readline')
    .createInterface({ input: process.stdin, crlfDelay: Infinity })
    .on('line', handle)
}
