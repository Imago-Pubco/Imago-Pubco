/** Lets any screen open a task or start a new one: the two dialogs exist once, in the shell. */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { linkFromPath } from './model';
import type { FromMail, TaskInput } from './store';
import { TaskDialog } from './TaskDialog';

export type NewTask = Partial<TaskInput> & { mail?: FromMail; /** Shown in the dialog only. */ mailLabel?: string };
interface Tasks { openTask: (id: string) => void; newTask: (from?: NewTask) => void }
const Ctx = createContext<Tasks>({ openTask: () => undefined, newTask: () => undefined });
export const useTasks = () => useContext(Ctx);

export function TaskProvider({ children }: { children: ReactNode }) {
  const loc = useLocation();
  const [open, setOpen] = useState<{ id: string } | { from: NewTask } | null>(null);
  const openTask = useCallback((id: string) => setOpen({ id }), []);
  // A task started from a record is linked to it.
  const newTask = useCallback((from: NewTask = {}) => setOpen({ from: { ...linkFromPath(loc.pathname, loc.search), ...from } }), [loc.pathname, loc.search]);
  const value = useMemo(() => ({ openTask, newTask }), [openTask, newTask]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {open && <TaskDialog key={'id' in open ? open.id : 'new'} id={'id' in open ? open.id : undefined} from={'from' in open ? open.from : undefined} onClose={() => setOpen(null)} />}
    </Ctx.Provider>
  );
}
