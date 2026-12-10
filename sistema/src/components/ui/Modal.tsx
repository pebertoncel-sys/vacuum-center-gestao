import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * Diálogo acessível baseado em <dialog> nativo: captura de foco, Esc para
 * fechar e retorno do foco ao elemento que abriu.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`w-[calc(100%-2rem)] ${size === 'lg' ? 'max-w-3xl' : 'max-w-lg'} rounded-lg border border-steel-200 p-0 shadow-xl backdrop:bg-steel-950/50`}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-steel-100 px-5 py-4">
            <div>
              <h2 id={titleId} className="text-base font-semibold text-steel-900">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-0.5 text-sm text-steel-500">
                  {description}
                </p>
              )}
            </div>
            <button type="button" onClick={onClose} className="rounded p-1 text-steel-500 hover:bg-steel-100" aria-label="Fechar">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </header>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t border-steel-100 bg-steel-50/50 px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
