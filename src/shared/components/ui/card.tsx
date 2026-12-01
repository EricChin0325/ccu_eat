import * as React from 'react';
import { cn } from '@/shared/lib/cn';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-lg)] border border-line-subtle bg-elevated text-ink shadow-[var(--shadow-sm)]',
        className,
      )}
      {...props}
    />
  );
}
