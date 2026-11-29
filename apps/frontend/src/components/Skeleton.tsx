import { cx } from '@/styles/cva';

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
	return <div className={cx('motion-safe:animate-pulse rounded-md bg-default/15', className)} {...props} />;
}

export { Skeleton };
