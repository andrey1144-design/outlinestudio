export type BlockType = 'heading' | 'text' | 'quote' | 'list' | 'code' | 'divider' | 'image' | 'video' | 'audio' | 'button' | 'footer' | 'pullquote' | 'expandable_quote' | 'details' | 'table' | 'math' | 'anchor' | 'map' | 'collage' | 'slideshow' | 'document' | 'animation' | 'voice_note';
export interface Block {
  id: string;
  type: BlockType;
  html?: string;
  src?: string;
  caption?: string;
  label?: string;
  action?: 'url' | 'ephemeral' | 'screen' | 'copy' | 'disabled';
  style?: 'danger' | 'success' | 'primary' | 'link';
  copyText?: string;
  emojiId?: string;
  url?: string;
  target?: string;
  replace?: boolean;
  title?: string;
  size?: number;
  rows?: string[][];
  sources?: string[];
  latitude?: number;
  longitude?: number;
  zoom?: number;
  ordered?: boolean;
  checklist?: boolean;
  language?: string;
  open?: boolean;
  spoiler?: boolean;
  captionAbove?: boolean;
  striped?: boolean;
  compact?: boolean;
}
export interface Post { id: string; blocks: Block[] }
export interface Project {
  id: string; name: string; main: Post; ephemeral: Post | null;
  updatedAt: string; createdAt: string; status: 'draft' | 'published';
  autoSync?: boolean;
  browserLinks?: boolean;
}
export interface Publication {
  id: string; projectId: string; chatId: string; messageId: number; createdAt: string;
}
export const blockTypes: BlockType[] = ['heading','text','quote','list','code','divider','image','video','audio','button','footer','pullquote','expandable_quote','details','table','math','anchor','map','collage','slideshow','document','animation','voice_note'];
export const textTypes=['heading','text','quote','list','code','footer','pullquote','expandable_quote','details'];
export const mediaTypes=['image','video','audio','document','animation','voice_note'];
export const galleryTypes=['collage','slideshow'];
