package com.syskan.lms.identity.application;

import java.util.List;

import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.domain.User;
import org.springframework.stereotype.Component;

/** Entity to response, by hand. The password hash and lockout fields are never copied. */
@Component
public class UserMapper {

    public UserResponse toResponse(User user) {
        return new UserResponse(user.getId(), user.getEmail(), user.getFirstName(), user.getLastName(),
                List.copyOf(user.roleNames()), user.getStatus(), user.getCreatedAt(), user.getLastLoginAt());
    }
}
