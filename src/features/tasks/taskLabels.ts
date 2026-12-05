import type { Task } from '../../domain/models';
import { msg } from '../../i18n/tx.ts';

export const taskStatusLabels: Record<Task['estado'], string> = {
  pendiente: msg('Pendiente'),
  en_curso: msg('En curso'),
  completada: msg('Completada'),
};
