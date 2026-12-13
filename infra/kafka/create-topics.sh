#!/bin/bash
# Creates every Kafka topic from HLD §4.7 plus its dead-letter topic (<topic>.DLT).
# Run by the one-shot "kafka-init" container in infra/compose/compose.yml after Kafka is healthy;
# services that use Kafka start only after it exits with 0. Safe to run again: existing topics are
# left alone. Auto topic creation is off on the broker, so a topic missing here does not exist.
#
# Dev and stage: 3 partitions, replication factor 1 (single broker). A dead-letter topic has the same
# partition count as its topic, because Spring Kafka's DeadLetterPublishingRecoverer keeps the partition.
set -euo pipefail

BOOTSTRAP="${KAFKA_BOOTSTRAP_SERVERS:-kafka:9092}"
PARTITIONS="${TOPIC_PARTITIONS:-3}"
REPLICATION="${TOPIC_REPLICATION_FACTOR:-1}"
KAFKA_TOPICS=/opt/kafka/bin/kafka-topics.sh
# The CLI is a JVM per call; keep each one small.
export KAFKA_HEAP_OPTS="${KAFKA_HEAP_OPTS:--Xms32m -Xmx128m}"

TOPICS=(
    lms.saga.enrolment.commands   # enrolment-assessment -> course-service (ValidateCourse)
    lms.saga.enrolment.replies    # course-service -> enrolment-assessment (CourseValidated, CourseRejected)
    lms.enrolment.events          # enrolment-assessment -> notification-reporting, review, content (D-15)
    lms.course.events             # course-service -> content, enrolment-assessment, notification-reporting
    lms.content.events            # content-service -> enrolment-assessment
    lms.assessment.events         # enrolment-assessment -> notification-reporting
    lms.review.events             # review-service -> notification-reporting
    lms.identity.events           # identity-service -> notification-reporting, api-gateway (D-17)
)

existing="$("$KAFKA_TOPICS" --bootstrap-server "$BOOTSTRAP" --list)"

pids=()
for topic in "${TOPICS[@]}"; do
    for name in "$topic" "$topic.DLT"; do
        if grep -qxF "$name" <<<"$existing"; then
            echo "exists:  $name"
            continue
        fi
        # Topics are independent, so create them in parallel (one JVM each).
        "$KAFKA_TOPICS" --bootstrap-server "$BOOTSTRAP" --create --if-not-exists --topic "$name" \
            --partitions "$PARTITIONS" --replication-factor "$REPLICATION" &
        pids+=("$!")
    done
done

failed=0
for pid in "${pids[@]}"; do
    wait "$pid" || failed=1
done
if [ "$failed" -ne 0 ]; then
    echo "ERROR: could not create every topic" >&2
    exit 1
fi

echo "Topics now on the broker:"
"$KAFKA_TOPICS" --bootstrap-server "$BOOTSTRAP" --list | grep '^lms\.'
