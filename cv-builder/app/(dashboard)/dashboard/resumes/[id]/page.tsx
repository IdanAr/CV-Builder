import { notFound } from 'next/navigation'
import { auth } from '@/lib/auth'
import { getResume } from '@/lib/api/resumes'
import { EditorShell } from '@/components/editor/EditorShell'
import { parseEditorTab } from '@/lib/editor/tabs'

export default async function ResumePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string | string[] }>
}) {
  const session = await auth()
  if (!session?.user?.id) notFound()

  const { id } = await params
  const { tab } = await searchParams
  const resume = await getResume(session.user.id, id)
  if (!resume) notFound()

  return (
    <EditorShell
      resumeId={String(resume._id)}
      title={resume.title}
      data={resume.data}
      meta={resume.meta}
      // Provenance, not content, so it is not part of the editor store, which
      // autosaves `data` and `meta`. See use-claim-review.ts.
      claims={(resume.pendingApprovals ?? []) as string[]}
      isFavorite={resume.isFavorite ?? false}
      initialTab={parseEditorTab(tab)}
    />
  )
}
