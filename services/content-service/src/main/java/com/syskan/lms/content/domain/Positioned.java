package com.syskan.lms.content.domain;

import java.util.UUID;

/** Something with a 1-based position among its siblings: a module in a course, a lesson in a module. */
public interface Positioned {

    UUID getId();

    int getPosition();

    void setPosition(int position);
}
