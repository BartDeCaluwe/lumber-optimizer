import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
export const Table = ({ className, ...p }: ComponentProps<'table'>) => <div className="overflow-x-auto"><table className={cn('w-full text-left', className)} {...p} /></div>;
export const TableRow = ({ className, ...p }: ComponentProps<'tr'>) => <tr className={cn('border-b border-border last:border-0', className)} {...p} />;
export const TableHead = (p: ComponentProps<'th'>) => <th className="px-2 py-2 max-md:px-1 font-medium text-muted-foreground" {...p} />;
export const TableCell = ({ className, ...p }: ComponentProps<'td'>) => <td className={cn('px-2 py-1.5 max-md:px-1', className)} {...p} />;
