export type BlockType = 'heading' | 'text' | 'quote' | 'list' | 'code' | 'divider' | 'image' | 'video' | 'audio' | 'button';
export interface Block {
  id: string;
  type: BlockType;
  html?: string;
  src?: string;
  caption?: string;
  label?: string;
  action?: 'url' | 'ephemeral' | 'screen';
  url?: string;
  target?: string;
  replace?: boolean;
}
export interface Post { id: string; blocks: Block[] }
export interface Project {
  id: string; name: string; main: Post; ephemeral: Post | null;
  updatedAt: string; createdAt: string; status: 'draft' | 'published';
}
export interface Publication {
  id: string; projectId: string; chatId: string; messageId: number; createdAt: string;
}
export const blockTypes: BlockType[] = ['heading','text','quote','list','code','divider','image','video','audio','button'];
