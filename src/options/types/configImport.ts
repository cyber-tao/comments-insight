import type { CrawlingConfig } from '@/types';

export type MergeChoice = 'current' | 'incoming';

export type MergeField =
  | 'siteName'
  | 'container'
  | 'item'
  | 'loadMoreBtn'
  | 'fieldUsername'
  | 'fieldContent'
  | 'fieldTimestamp'
  | 'fieldLikes'
  | 'repliesContainer'
  | 'repliesItem'
  | 'repliesFieldUsername'
  | 'repliesFieldContent'
  | 'repliesFieldTimestamp'
  | 'repliesFieldLikes'
  | 'repliesExpandBtn'
  | 'videoTime'
  | 'postContent'
  | 'postTime';

export interface ConflictItem {
  existing: CrawlingConfig;
  incoming: CrawlingConfig;
  diffFields: MergeField[];
  choices: Record<MergeField, MergeChoice>;
}

export const MERGE_FIELDS: MergeField[] = [
  'siteName',
  'container',
  'item',
  'loadMoreBtn',
  'fieldUsername',
  'fieldContent',
  'fieldTimestamp',
  'fieldLikes',
  'repliesContainer',
  'repliesItem',
  'repliesFieldUsername',
  'repliesFieldContent',
  'repliesFieldTimestamp',
  'repliesFieldLikes',
  'repliesExpandBtn',
  'videoTime',
  'postContent',
  'postTime',
];
