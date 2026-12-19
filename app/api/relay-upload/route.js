import { NextResponse } from 'next/server'
import { supabase } from '../../../utils/supabase'

export const dynamic = 'force-dynamic'

function getGitHubConfig() {
  const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim()
  const fallbackRepo =
    process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
      ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}`
      : ''
  const repo = (process.env.GITHUB_REPO || fallbackRepo).trim()
  const ref = (
    process.env.GITHUB_BRANCH ||
    process.env.VERCEL_GIT_COMMIT_REF ||
    'main'
  ).trim()

  return { token, repo, ref }
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'GAYNly-Admin-Relay',
  }
}

async function fetchActiveStepName(repo, token, run) {
  let stepName = run.status === 'queued' ? 'Queued on GitHub Runner...' : 'Running relay job...'
  try {
    const jobsRes = await fetch(
      `https://api.github.com/repos/${repo}/actions/runs/${run.id}/jobs`,
      {
        headers: ghHeaders(token),
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      }
    )
    if (jobsRes.ok) {
      const jobsJson = await jobsRes.json()
      const job = jobsJson?.jobs?.[0]
      const steps = Array.isArray(job?.steps) ? job.steps : []
      const activeStep =
        steps.find((s) => s.status === 'in_progress') ||
        steps.find((s) => s.conclusion === 'failure') ||
        [...steps].reverse().find((s) => s.status === 'completed')
      if (activeStep?.name) {
        stepName = activeStep.name
      }
    }
  } catch {
    // ignore step detail failure
  }
  return stepName
}

export async function POST(request) {
  try {
    const { token, repo, ref } = getGitHubConfig()

    if (!token) {
      return NextResponse.json(
        { error: 'Missing GITHUB_TOKEN in Vercel Environment Variables.' },
        { status: 400 }
      )
    }
    if (!repo || !repo.includes('/')) {
      return NextResponse.json(
        { error: 'Missing GITHUB_REPO (e.g. username/admin_gynly_v2) in Vercel Environment Variables.' },
        { status: 400 }
      )
    }

    const body = await request.json()

    // BATCH STATUS POLLING FOR BULK RECONCILE
    if (body.action === 'batch_status') {
      const jobs = Array.isArray(body.jobs) ? body.jobs : []
      if (jobs.length === 0) {
        return NextResponse.json({ results: {} })
      }

      const runsRes1 = await fetch(
        `https://api.github.com/repos/${repo}/actions/workflows/relay-upload.yml/runs?event=workflow_dispatch&per_page=100&page=1`,
        {
          headers: ghHeaders(token),
          signal: AbortSignal.timeout(8000),
          cache: 'no-store',
        }
      )

      if (!runsRes1.ok) {
        const errText = await runsRes1.text().catch(() => '')
        return NextResponse.json(
          { error: `GitHub Runs API HTTP ${runsRes1.status}: ${errText.slice(0, 150)}` },
          { status: runsRes1.status }
        )
      }

      const runsJson1 = await runsRes1.json()
      let runs = Array.isArray(runsJson1?.workflow_runs) ? runsJson1.workflow_runs : []

      if (jobs.length > 40 && runs.length === 100) {
        const runsRes2 = await fetch(
          `https://api.github.com/repos/${repo}/actions/workflows/relay-upload.yml/runs?event=workflow_dispatch&per_page=100&page=2`,
          {
            headers: ghHeaders(token),
            signal: AbortSignal.timeout(6000),
            cache: 'no-store',
          }
        ).catch(() => null)
        if (runsRes2?.ok) {
          const runsJson2 = await runsRes2.json().catch(() => null)
          if (Array.isArray(runsJson2?.workflow_runs)) {
            runs = [...runs, ...runsJson2.workflow_runs]
          }
        }
      }

      const results = {}
      const completedVideoIds = []
      const inProgressItems = []

      for (const item of jobs) {
        const jobTag = String(item.jobTag || '').trim()
        const videoId = String(item.videoId || '').trim()
        if (!jobTag) continue

        const run = runs.find((r) => String(r?.name || '').includes(jobTag))
        if (!run) {
          results[jobTag] = {
            found: false,
            status: 'queued',
            conclusion: null,
            stepName: 'Waiting for GitHub Runner to register job...',
          }
          continue
        }

        const entry = {
          found: true,
          runId: run.id,
          htmlUrl: run.html_url,
          status: run.status,
          conclusion: run.conclusion,
          stepName:
            run.status === 'queued'
              ? 'Queued on GitHub Runner...'
              : run.status === 'completed'
              ? run.conclusion === 'success'
                ? 'Completed'
                : `Failed (${run.conclusion || 'error'})`
              : 'Running relay job...',
          updatedVideoUrl: '',
        }

        results[jobTag] = entry

        if (run.status === 'in_progress') {
          inProgressItems.push({ entry, run })
        } else if (run.status === 'completed' && videoId && videoId !== 'manual') {
          const numId = Number(videoId)
          if (!isNaN(numId) && numId > 0) {
            completedVideoIds.push({ jobTag, videoId: numId })
          }
        }
      }

      // Fetch step detail only for currently running jobs (max 20)
      if (inProgressItems.length > 0) {
        await Promise.all(
          inProgressItems.slice(0, 20).map(async ({ entry, run }) => {
            entry.stepName = await fetchActiveStepName(repo, token, run)
          })
        )
      }

      // Fetch updated video_url for all completed jobs in a single Supabase query
      if (completedVideoIds.length > 0) {
        const uniqueIds = Array.from(new Set(completedVideoIds.map((x) => x.videoId)))
        const { data: videoRows } = await supabase
          .from('videos')
          .select('id, video_url')
          .in('id', uniqueIds)

        const urlById = {}
        for (const row of videoRows || []) {
          urlById[row.id] = row.video_url || ''
        }

        for (const { jobTag, videoId } of completedVideoIds) {
          if (results[jobTag] && urlById[videoId]) {
            results[jobTag].updatedVideoUrl = urlById[videoId]
          }
        }
      }

      return NextResponse.json({ results })
    }

    const {
      videoId,
      sourceUrls = '',
      manualRawUrl = '',
      targetHostType = '',
      title = 'video',
    } = body

    const cleanTargets = Array.from(
      new Set(
        String(targetHostType || '')
          .split(',')
          .map((t) => t.toLowerCase().trim())
          .filter((t) => t && t !== 'myvidster' && t !== 'unknown')
      )
    )

    if (cleanTargets.length === 0) {
      return NextResponse.json({ error: 'Invalid target host(s).' }, { status: 400 })
    }
    if (!String(sourceUrls).trim() && !String(manualRawUrl).trim()) {
      return NextResponse.json(
        { error: 'Provide at least one active embed URL or a manual raw link.' },
        { status: 400 }
      )
    }

    const jobTag = `rly-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

    const dispatchRes = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/relay-upload.yml/dispatches`,
      {
        method: 'POST',
        headers: ghHeaders(token),
        body: JSON.stringify({
          ref,
          inputs: {
            video_id: String(videoId || 'manual'),
            source_urls: String(sourceUrls || '').trim(),
            manual_raw_url: String(manualRawUrl || '').trim(),
            target_host: cleanTargets.join(','),
            title: String(title || 'video').trim().slice(0, 150),
            job_tag: jobTag,
          },
        }),
        cache: 'no-store',
      }
    )

    if (!dispatchRes.ok) {
      const errText = await dispatchRes.text().catch(() => '')
      let errJson = null
      try {
        errJson = JSON.parse(errText)
      } catch {
        // ignore
      }
      const msg =
        errJson?.message ||
        errText.slice(0, 200) ||
        `GitHub API HTTP ${dispatchRes.status}`
      return NextResponse.json(
        { error: `GitHub Dispatch failed: ${msg}` },
        { status: dispatchRes.status }
      )
    }

    return NextResponse.json({
      success: true,
      jobTag,
      repo,
      ref,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function GET(request) {
  try {
    const { token, repo } = getGitHubConfig()
    if (!token || !repo) {
      return NextResponse.json(
        { error: 'Missing GITHUB_TOKEN or GITHUB_REPO.' },
        { status: 400 }
      )
    }

    const { searchParams } = new URL(request.url)
    const jobTag = (searchParams.get('jobTag') || '').trim()
    const videoId = (searchParams.get('videoId') || '').trim()

    if (!jobTag) {
      return NextResponse.json({ error: 'Missing jobTag' }, { status: 400 })
    }

    const runsRes = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/relay-upload.yml/runs?event=workflow_dispatch&per_page=100`,
      {
        headers: ghHeaders(token),
        cache: 'no-store',
      }
    )

    if (!runsRes.ok) {
      const errText = await runsRes.text().catch(() => '')
      return NextResponse.json(
        { error: `GitHub Runs API HTTP ${runsRes.status}: ${errText.slice(0, 150)}` },
        { status: runsRes.status }
      )
    }

    const runsJson = await runsRes.json()
    const runs = Array.isArray(runsJson?.workflow_runs) ? runsJson.workflow_runs : []
    const run = runs.find((r) => String(r?.name || '').includes(jobTag))

    if (!run) {
      return NextResponse.json({
        found: false,
        status: 'queued',
        conclusion: null,
        stepName: 'Waiting for GitHub Runner to register job...',
      })
    }

    const stepName = await fetchActiveStepName(repo, token, run)

    let updatedVideoUrl = ''
    if (run.status === 'completed' && videoId && videoId !== 'manual') {
      const { data: videoRow } = await supabase
        .from('videos')
        .select('video_url')
        .eq('id', videoId)
        .maybeSingle()
      if (videoRow?.video_url) {
        updatedVideoUrl = videoRow.video_url
      }
    }

    return NextResponse.json({
      found: true,
      runId: run.id,
      htmlUrl: run.html_url,
      status: run.status,
      conclusion: run.conclusion,
      stepName,
      updatedVideoUrl,
    })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}