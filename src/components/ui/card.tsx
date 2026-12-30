import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
export const Card = ({ className, ...p }: ComponentProps<'section'>) =>
  <section className={cn('rounded-xl border border-border bg-card shadow-xs', className)} {...p} />;
export const CardHeader = ({ className, ...p }: ComponentProps<'div'>) =>
  <div className={cn('flex flex-wrap items-center justify-between gap-2 px-4 pt-4', className)} {...p} />;
export const CardTitle = (p: ComponentProps<'h2'>) => <h2 className="text-base font-semibold" {...p} />;
export const CardContent = ({ className, ...p }: ComponentProps<'div'>) => <div className={cn('p-4', className)} {...p} />;
