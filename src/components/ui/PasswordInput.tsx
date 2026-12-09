import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { passwordStrength } from '@/lib/validation';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { showStrength?: boolean; strengthValue?: string };

export const PasswordInput = forwardRef<HTMLInputElement, Props>(function PasswordInput(
  { showStrength, strengthValue = '', className, ...rest },
  ref,
) {
  const [visible, setVisible] = useState(false);
  const score = passwordStrength(strengthValue);
  const labels = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte'];
  const colors = ['bg-red-500', 'bg-red-400', 'bg-amber-400', 'bg-emerald-400', 'bg-emerald-600'];

  return (
    <div>
      <div className="relative">
        <input ref={ref} type={visible ? 'text' : 'password'} className={`input pr-10 ${className ?? ''}`} {...rest} />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-steel-500 hover:text-steel-800"
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={visible}
        >
          {visible ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
        </button>
      </div>
      {showStrength && strengthValue && (
        <div className="mt-2 flex items-center gap-2" aria-live="polite">
          <div className="flex flex-1 gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`h-1 flex-1 rounded ${i < score ? colors[score] : 'bg-steel-200'}`} />
            ))}
          </div>
          <span className="text-xs text-steel-500">Força: {labels[score]}</span>
        </div>
      )}
    </div>
  );
});
