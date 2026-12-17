import { useEffect } from 'react';
import Icon from './Icon.jsx';

export default function Modal({ title, onClose, children, size = 'lg' }) {
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <section
        aria-labelledby="modal-title"
        aria-modal="true"
        className={`max-h-[90vh] w-full overflow-y-auto rounded-xl border border-[#343c47] bg-[#11151c] shadow-2xl ${
          size === 'md' ? 'max-w-xl' : 'max-w-3xl'
        }`}
        role="dialog"
      >
        <header className="flex items-center justify-between border-b border-[#272e38] px-5 py-4">
          <h2 className="text-sm font-semibold text-white" id="modal-title">
            {title}
          </h2>
          <button
            aria-label="Close dialog"
            className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-white"
            onClick={onClose}
            type="button"
          >
            <Icon name="x" />
          </button>
        </header>
        <div className="p-5">{children}</div>
      </section>
    </div>
  );
}
