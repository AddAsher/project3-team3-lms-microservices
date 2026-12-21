-- The course's name for notification messages, from the title in CoursePublished. Null for a course published
-- before the event carried it; messages then don't name the course.
ALTER TABLE course_trainer ADD COLUMN title varchar(200);
