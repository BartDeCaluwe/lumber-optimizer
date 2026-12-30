import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const variants = cva('inline-flex items-center justify-center rounded-md font-medium transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-ring outline-none disabled:opacity-50 disabled:pointer-events-none', {
  variants: {
    variant: { default: 'bg-primary text-primary-foreground hover:opacity-90', outline: 'border border-input bg-card hover:bg-muted', ghost: 'text-muted-foreground hover:bg-muted hover:text-foreground' },
    size: { default: 'h-9 px-4', sm: 'h-8 px-3', lg: 'h-11 px-6 text-base' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});
export function Button({ className, variant, size, ...props }: ComponentProps<'button'> & VariantProps<typeof variants>) {
  return <button type="button" className={cn(variants({ variant, size }), className)} {...props} />;
}
