import type { StoreTaskAction } from '../../../models/store-task-v2.model';
import type { GisTaskWorkflow } from '../../../services/gis-task-workflow.service';
import type { GisProjectTasks, GisStoreDraft } from './gis-project-task-snapshot';

const AUTOSAVE_INTERVAL_MS = 5 * 60 * 1000;

interface AutosaveEditorState {
  mounted: boolean;
  loading: boolean;
  editing: boolean;
  dragging: boolean;
  networkChangePending: boolean;
}

export class GisProjectAutosave {
  private timer?: ReturnType<typeof setInterval>;
  private saving?: AbortController;
  private resultDraft?: GisStoreDraft;

  constructor(
    private readonly source: {
      tasks: Pick<GisProjectTasks, 'taskName' | 'save' | 'markLoaded' | 'hasChanges' | 'captureStoreDraft'>;
      workflow: Pick<
        GisTaskWorkflow,
        'projectTaskId' | 'runEditorOperation' | 'actionFor' | 'readExistingProjectNames' | 'planSave'
      >;
      readEditor(): AutosaveEditorState;
      readSession(): { userId: string; sessionId: string };
      saved(action: StoreTaskAction, name: string): void;
      duplicateName(): void;
      failed(error: unknown): void;
    },
  ) {}

  start(enablePeriodicSave = true): void {
    this.stop();
    if (enablePeriodicSave) this.timer = setInterval(() => void this.saveIfChanged(), AUTOSAVE_INTERVAL_MS);
    if (this.source.workflow.projectTaskId) this.source.tasks.markLoaded();
    else void this.saveIfChanged();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.saving?.abort();
    this.saving = undefined;
    this.clearResultDraft();
  }

  clearResultDraft(): void {
    this.resultDraft = undefined;
  }

  async captureBeforeResults(signal: AbortSignal): Promise<void> {
    this.clearResultDraft();
    const { tasks } = this.source;
    if (this.timer === undefined || signal.aborted || !tasks.hasChanges) return;
    try {
      // Capture the edit scene before result overlays can change its measured bounds.
      const draft = await tasks.captureStoreDraft(tasks.taskName, signal);
      if (!signal.aborted) this.resultDraft = draft;
    } catch (error) {
      if (!signal.aborted) this.source.failed(error);
    }
  }

  private canSave(): boolean {
    const { mounted, loading, editing, dragging, networkChangePending } = this.source.readEditor();
    return mounted && !loading && (editing || !!this.resultDraft) && !dragging && !networkChangePending;
  }

  async saveIfChanged(): Promise<void> {
    const { tasks, workflow } = this.source;
    if (!this.canSave() || (workflow.projectTaskId && !tasks.hasChanges)) return;

    await workflow.runEditorOperation('save', async (operationSignal) => {
      const controller = new AbortController();
      this.saving = controller;
      const { signal } = controller;
      const abort = () => controller.abort();
      operationSignal.addEventListener('abort', abort, { once: true });
      try {
        const name = tasks.taskName;
        const action = workflow.actionFor(name);
        if (action === 'storeAsNew') {
          const { userId, sessionId } = this.source.readSession();
          const names = await workflow.readExistingProjectNames(userId, sessionId, signal);
          if (signal.aborted || name !== tasks.taskName || !this.canSave()) return;
          if (workflow.planSave(name, names).duplicate) {
            this.source.duplicateName();
            return;
          }
        }

        const draft = this.source.readEditor().editing ? undefined : this.resultDraft;
        const saved = await tasks.save(action, name, signal, draft);
        if (!signal.aborted) {
          if (draft === this.resultDraft) this.clearResultDraft();
          this.source.saved(saved.action, name);
        }
      } catch (error) {
        if (!signal.aborted) this.source.failed(error);
      } finally {
        operationSignal.removeEventListener('abort', abort);
        if (this.saving === controller) this.saving = undefined;
      }
    });
  }
}
