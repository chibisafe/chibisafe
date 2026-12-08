import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { FastifyPluginAsync } from 'fastify';
import { oauthChallenge, oauthRequestGrant } from '@/mcp/authorization.ts';
import { MCP_TOOLS } from '@/mcp/catalogue.ts';
import { oauthUrls } from '@/mcp/config.ts';
import { z } from '@/schemas/zod.ts';
import { AUDIT_ACTIONS, recordAuditLog } from '@/util/auditLogs.ts';
import { getSiteName } from '@/util/settings.ts';

const envelope = z
	.object({
		params: z.record(z.string(), z.string()).optional(),
		query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
		body: z.unknown().optional(),
	})
	.strict();
const toolError = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

const route: FastifyPluginAsync = async (app) => {
	app.route({
		method: ['GET', 'POST', 'DELETE'],
		url: '/api/mcp',
		schema: { hide: true },
		handler: async (request, reply) => {
			const grant = oauthRequestGrant(request);
			if (!grant) return oauthChallenge(reply);
			reply.header('cache-control', 'no-store');
			if (request.method !== 'POST')
				return reply.header('allow', 'POST').status(405).send({ message: 'Use MCP Streamable HTTP POST requests.' });
			const server = new Server(
				{ name: 'files', title: await getSiteName(), version: '0.1.0' },
				{ capabilities: { tools: {} } },
			);
			const transport = new WebStandardStreamableHTTPServerTransport({
				sessionIdGenerator: undefined,
				enableJsonResponse: true,
			});
			server.setRequestHandler(ListToolsRequestSchema, async () => ({
				tools: MCP_TOOLS.map((tool) => ({
					name: tool.name,
					description: tool.description,
					inputSchema: { ...z.toJSONSchema(tool.inputSchema, { io: 'input' }), type: 'object' as const },
					...(tool.outputSchema
						? { outputSchema: { ...z.toJSONSchema(tool.outputSchema), type: 'object' as const } }
						: {}),
					annotations: {
						readOnlyHint: tool.scopes.every((scope) => scope.endsWith(':read')),
						destructiveHint: tool.destructive,
						openWorldHint: tool.openWorld ?? (tool.name.includes('share') || tool.name === 'invites_create'),
					},
					securitySchemes: [{ type: 'oauth2', scopes: tool.scopes }],
					_meta: {
						securitySchemes: [{ type: 'oauth2', scopes: tool.scopes }],
						...(tool.fileParams ? { 'openai/fileParams': tool.fileParams } : {}),
					},
				})),
			}));
			server.setRequestHandler(CallToolRequestSchema, async (call) => {
				const tool = MCP_TOOLS.find((candidate) => candidate.name === call.params.name);
				if (!tool) return toolError('Unknown tool.');
				if (!tool.scopes.every((scope) => grant.scopes.includes(scope)))
					return {
						...toolError(`Authorize these scopes to use this tool: ${tool.scopes.join(' ')}`),
						_meta: {
							'mcp/www_authenticate': [
								`Bearer resource_metadata="${oauthUrls().metadata}", error="insufficient_scope", error_description="Authorize the required scopes to use this tool.", scope="${tool.scopes.join(' ')}"`,
							],
						},
					};
				const args = call.params.arguments ?? {};
				const parsed = tool.inputSchema.safeParse(args);
				if (!parsed.success) return toolError(`Invalid arguments: ${parsed.error.message}`);
				// Forward the validated wire values; REST owns transformations such as query booleans.
				const input = tool.inputMode === 'body' ? { body: args } : envelope.parse(args);
				let path = tool.path;
				for (const [key, value] of Object.entries(input.params ?? {})) {
					if (value === '.' || value === '..') return toolError('Invalid path parameter.');
					path = path.replace(`:${key}`, encodeURIComponent(value));
				}
				const query = new URLSearchParams();
				for (const [key, value] of Object.entries(input.query ?? {})) query.set(key, String(value));
				if (query.size) path += `?${query}`;
				const response = await app.inject({
					method: tool.method,
					url: path,
					headers: {
						authorization: request.headers.authorization,
						'user-agent': request.headers['user-agent'] ?? 'Files MCP',
					},
					remoteAddress: request.ip,
					...(input.body === undefined
						? {}
						: {
								payload: JSON.stringify(input.body),
								headers: {
									authorization: request.headers.authorization,
									'user-agent': request.headers['user-agent'] ?? 'Files MCP',
									'content-type': 'application/json',
								},
							}),
				});
				if (tool.scopes.some((scope) => !scope.endsWith(':read')))
					recordAuditLog({
						action: AUDIT_ACTIONS.MCP_TOOL_CALLED,
						actorAuthMethod: 'oauth',
						actorUserId: grant.user_id,
						targetType: 'oauth_connection',
						targetUuid: grant.id,
						requestIp: request.ip,
						userAgent: request.headers['user-agent'],
						metadata: { tool: tool.name, status: response.statusCode, oauthClientId: grant.client_id },
					});
				const success = response.statusCode >= 200 && response.statusCode < 300;
				const challenge = response.headers['www-authenticate'];
				if (!success && typeof challenge === 'string')
					return { ...toolError(response.body), _meta: { 'mcp/www_authenticate': [challenge] } };
				if (response.body.length > 2_000_000)
					return toolError(
						`The operation returned HTTP ${response.statusCode}, but its result is too large. Use a smaller page size for reads.`,
					);
				if (success && tool.mapResult) {
					const mapped = tool.mapResult(JSON.parse(response.body));
					return {
						isError: mapped.isError,
						structuredContent: mapped.data,
						content: [{ type: 'text', text: JSON.stringify(mapped.data) }],
					};
				}
				return {
					isError: !success,
					content: [{ type: 'text', text: response.body || (success ? 'Completed.' : `HTTP ${response.statusCode}`) }],
				};
			});
			try {
				await server.connect(transport);
				const headers = new Headers();
				for (const name of ['accept', 'content-type', 'mcp-protocol-version', 'mcp-session-id']) {
					const value = request.headers[name];
					if (typeof value === 'string') headers.set(name, value);
				}
				const response = await transport.handleRequest(new Request(oauthUrls().resource, { method: 'POST', headers }), {
					parsedBody: request.body,
				});
				reply.status(response.status);
				for (const [name, value] of response.headers) reply.header(name, value);
				return await reply.send(await response.text());
			} finally {
				await server.close();
			}
		},
	});
};

export default route;
