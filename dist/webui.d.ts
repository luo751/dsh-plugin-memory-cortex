import { type IncomingMessage, type ServerResponse } from 'node:http';
import type { Config } from './config.js';
import type { MemoryCortexApi } from './types.js';
/**
 * Local-only HTTP server providing the bilingual plain-language visual Memory Management Web UI.
 */
export declare class MemoryWebUiServer {
    private readonly service;
    private readonly config;
    private server;
    private readonly sockets;
    private boundUrl;
    private boundPort;
    constructor(service: MemoryCortexApi, config: Config);
    get url(): string | null;
    get port(): number | null;
    start(): Promise<string>;
    stop(): Promise<void>;
    private resolveLang;
    private resolveFolderKey;
    private getFolderNameMap;
    private getPersonaMap;
    private getSessionTitleMap;
    private toFriendlyCard;
    private resolveFolderProjectKey;
    private buildOverview;
    private isLoopbackHost;
    private parseHostParts;
    private isSameOriginHost;
    /**
     * Protect local-only HTTP endpoints against DNS rebinding and cross-site CSRF writes.
     */
    private validateRequestSecurity;
    handleRequest(req: IncomingMessage, res: ServerResponse, basePath?: string): Promise<void>;
}
//# sourceMappingURL=webui.d.ts.map