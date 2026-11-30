import json
import logging
import time

from app.services.papers import process_paper_job
from app.services.supabase_rest import download_storage_object, request

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("vinaa.worker")


def run() -> None:
    logger.info("VINAA paper worker started; waiting for persisted analysis jobs")
    while True:
        try:
            jobs = request("rest/v1/rpc/claim_analysis_job", method="POST", body=b"{}") or []
            if not jobs:
                time.sleep(2)
                continue
            job = jobs[0]
            logger.info("Processing persisted job %s", job["job_id"])
            try:
                pdf_bytes = download_storage_object(job["storage_path"])
                process_paper_job(str(job["job_id"]), str(job["paper_id"]), pdf_bytes)
            except Exception:
                logger.exception("Paper job %s could not be processed", job.get("job_id"))
                request(
                    f"rest/v1/analysis_jobs?id=eq.{job['job_id']}",
                    method="PATCH",
                    body=json.dumps({"status": "pending", "error_code": "WORKER_RETRY", "locked_at": None}).encode(),
                    prefer="return=minimal",
                )
        except Exception:
            logger.exception("Worker loop could not claim a paper job")
            time.sleep(5)


if __name__ == "__main__":
    run()
