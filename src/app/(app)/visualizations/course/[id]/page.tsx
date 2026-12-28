import { Suspense } from 'react';
import { CourseVisualizationPage } from '@/blocks/b8-visualization/components/course-visualization-page';
import { ChartLoadingSkeleton } from '@/blocks/b8-visualization/components/chart-loading-skeleton';

export default async function CourseVisualizationRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<ChartLoadingSkeleton height={400} />}>
      <CourseVisualizationPage courseId={id} />
    </Suspense>
  );
}
