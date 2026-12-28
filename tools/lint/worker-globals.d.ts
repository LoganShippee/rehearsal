// Ambient declarations for Cloudflare Workers runtime + shared web/ws-format.js helper.

declare var esc: any;

interface RequestInit {
  cf?: Record<string, any>;
}
