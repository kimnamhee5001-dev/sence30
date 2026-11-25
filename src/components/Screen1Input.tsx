import React from 'react';
import { ArrowRight, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { ExpressionItem } from '../types/scene30';

interface Screen1InputProps {
  expressions: ExpressionItem[];
  onChange: (next: ExpressionItem[]) => void;
  onResetSample: () => void;
  onNext: () => void;
}

export const Screen1Input: React.FC<Screen1InputProps> = ({
  expressions,
  onChange,
  onResetSample,
  onNext,
}) => {
  const handleFieldChange = (
    id: string,
    field: keyof Omit<ExpressionItem, 'id'>,
    value: string
  ) => {
    onChange(
      expressions.map((item) =>
        item.id === id ? { ...item, [field]: value } : item
      )
    );
  };

  const handleAddExpression = () => {
    onChange([
      ...expressions,
      {
        id: `exp-${Date.now()}`,
        expression: '',
        koreanMeaning: '',
        movie: '',
      },
    ]);
  };

  const handleRemove = (id: string) => {
    if (expressions.length <= 5) return;
    onChange(expressions.filter((item) => item.id !== id));
  };

  const filledCount = expressions.filter(
    (e) => e.expression.trim().length > 0 && e.koreanMeaning.trim().length > 0
  ).length;
  const isValid = expressions.length >= 5 && filledCount >= 5;

  return (
    <section className="space-y-6 pb-24 sm:pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-[#2B6E68]">
            Step 1 of 5 · Expressions
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#1E242B]">
            Movie expressions to turn into a film
          </h1>
          <p className="text-base text-[#5A6472] max-w-2xl leading-relaxed">
            Enter at least 5 English expressions you learned from movies, along with their Korean meaning and movie title.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetSample}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E6E2DA] bg-white text-sm font-medium text-[#5A6472] hover:text-[#1E242B] hover:bg-[#F3F0EA] transition-colors inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Load Café Sample</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {expressions.map((item, idx) => (
          <div
            key={item.id}
            className="bg-white border border-[#E6E2DA] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(30,36,43,0.04)]"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-[#5A6472] font-mono-nums">
                Expression {String(idx + 1).padStart(2, '0')}
              </span>
              {expressions.length > 5 && (
                <button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  aria-label={`Remove expression ${idx + 1}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5A6472] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor={`exp-${item.id}`}
                  className="block text-sm font-semibold text-[#1E242B] mb-1.5"
                >
                  English Expression
                </label>
                <input
                  id={`exp-${item.id}`}
                  type="text"
                  value={item.expression}
                  onChange={(e) =>
                    handleFieldChange(item.id, 'expression', e.target.value)
                  }
                  placeholder="e.g. on edge"
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base sm:text-lg font-semibold text-[#1E242B] placeholder:text-[#94A3B8] focus:bg-white focus:border-[#2B6E68] focus:outline-none transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`kor-${item.id}`}
                    className="block text-sm font-medium text-[#5A6472] mb-1.5"
                  >
                    Korean Meaning
                  </label>
                  <input
                    id={`kor-${item.id}`}
                    type="text"
                    value={item.koreanMeaning}
                    onChange={(e) =>
                      handleFieldChange(item.id, 'koreanMeaning', e.target.value)
                    }
                    placeholder="예민하고 긴장된"
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base text-[#1E242B] placeholder:text-[#94A3B8] focus:bg-white focus:border-[#2B6E68] focus:outline-none transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`mov-${item.id}`}
                    className="block text-sm font-medium text-[#5A6472] mb-1.5"
                  >
                    Movie
                  </label>
                  <input
                    id={`mov-${item.id}`}
                    type="text"
                    value={item.movie}
                    onChange={(e) =>
                      handleFieldChange(item.id, 'movie', e.target.value)
                    }
                    placeholder="e.g. Inside Out 2"
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base text-[#1E242B] placeholder:text-[#94A3B8] focus:bg-white focus:border-[#2B6E68] focus:outline-none transition-colors"
                  />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 pt-2">
        <button
          type="button"
          onClick={handleAddExpression}
          className="min-h-[52px] px-5 py-3 rounded-xl border border-[#E6E2DA] bg-white text-base font-semibold text-[#1E242B] hover:bg-[#F3F0EA] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-5 h-5 text-[#2B6E68]" />
          <span>Add Another Expression</span>
        </button>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <span className="text-sm text-[#5A6472] text-center sm:text-right font-mono-nums">
            {filledCount} / 5 minimum ready
          </span>
          <button
            type="button"
            disabled={!isValid}
            onClick={onNext}
            className="min-h-[54px] px-7 py-3.5 rounded-xl bg-[#2B6E68] text-white text-base sm:text-lg font-semibold hover:bg-[#235954] disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <span>Next: Scene Setup</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </section>
  );
};
