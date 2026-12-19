package id.jettyflow.penerima

import android.app.job.JobParameters
import android.app.job.JobService

/** Periodic (15 minutes) and retry job: heartbeat, refresh groups, send what is queued. */
class SyncJobService : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Sync.heartbeatAsync(this)
        return false
    }

    override fun onStopJob(params: JobParameters): Boolean = true
}
