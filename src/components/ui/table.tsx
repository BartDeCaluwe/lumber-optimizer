import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
export const Table = (p: ComponentProps<'table'>) => <div className="overflow-x-auto"><table className="w-full text-left" {...p} /></div>;
export const TableRow = ({ className, ...p }: ComponentProps<'tr'>) => <tr className={cn('border-b border-border last:border-0', className)} {...p} />;
export const TableHead = (p: ComponentProps<'th'>) => <th className="px-2 py-2 font-medium text-muted-foreground" {...p} />;
export const TableCell = ({ className, ...p }: ComponentProps<'td'>) => <td className={cn('px-2 py-1.5', className)} {...p} />;
