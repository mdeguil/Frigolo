import { recordChange } from '@/data/record-change';

export function createList(name: string): Promise<void> {
  return recordChange({
    table: 'lists',
    rowId: crypto.randomUUID(),
    op: 'create',
    fields: { name, createdAt: new Date().toISOString() },
  });
}

export function renameList(id: string, name: string): Promise<void> {
  return recordChange({ table: 'lists', rowId: id, op: 'update', fields: { name } });
}

export function deleteList(id: string): Promise<void> {
  const deletedAt = new Date().toISOString();
  return recordChange({ table: 'lists', rowId: id, op: 'update', fields: { deletedAt } });
}
