use actix_web::{HttpRequest, HttpResponse, Responder, http::StatusCode, middleware::from_fn,
    web, get, patch, post};
use uuid::Uuid;

use crate::{
    api::{helpers::admin_check},
    constants::MAX_PAGE_SIZE,
    db::DbPool,
    middleware::jwt_auth,
    queries::{
        refresh_tokens::delete_user_refresh_tokens,
        users::{count_users, find_user_by_id, is_user_admin,
            list_users, modify_status, search_users, user_status},
    },
    structs::requests::{BoolResponse, IntResponse, MessageResponse, SearchUsersRequest,
        UserCountQuery, UserInfoExt, UserRangeRequest, UserStatusURL},
    utils::http_err
};

const VALID_STATUSES: [&str; 3] = ["waiting", "active", "blocked"];

fn is_valid_status(status: &str) -> bool {
    VALID_STATUSES.contains(&status)
}

#[utoipa::path(
    get,
    path = "/api/admin/is_admin/{id}",
    responses(
        (status = 200, description = "Is admin", content_type = "application/json", body = BoolResponse),
        (status = 401, description = "Invalid bearer token", content_type = "application/json", body = MessageResponse),
        (status = 403, description = "You are not an admin", content_type = "application/json", body = MessageResponse),
        (status = 404, description = "User not found", content_type = "application/json", body = MessageResponse),
        (status = 500, description = "Internal server error", content_type = "application/json", body = MessageResponse)
    )
)]
#[get("/is_admin/{id}")]
pub async fn is_admin(
    req: HttpRequest,
    id: web::Path<Uuid>,
    db: web::Data<DbPool>,
) -> impl Responder {
    let mut conn = match db.get().await {
        Ok(conn) => conn,
        Err(_) => return http_err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to connect to database"),
    };

    if let Err(err) = admin_check(&req, &mut conn).await {
        return err;
    }

    return match find_user_by_id(&mut conn, *id).await {
        Ok(Some(_)) => {
            match is_user_admin(&mut conn, *id).await {
                Ok(true) => HttpResponse::Ok().json(BoolResponse { value: true }),
                Ok(false) => HttpResponse::Ok().json(BoolResponse { value: false }),
                Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
            }
        },
        Ok(None) => http_err(StatusCode::NOT_FOUND, "User not found"),
        Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
    };
}

#[utoipa::path(
    get,
    path = "/api/admin/status/{id}",
    responses(
        (status = 200, description = "User status", content_type = "application/json", body = MessageResponse),
        (status = 401, description = "Invalid bearer token", content_type = "application/json", body = MessageResponse),
        (status = 403, description = "You are not an admin", content_type = "application/json", body = MessageResponse),
        (status = 404, description = "User not found", content_type = "application/json", body = MessageResponse),
        (status = 500, description = "Internal server error", content_type = "application/json", body = MessageResponse)
    )
)]
#[get("/status/{id}")]
pub async fn status_user(
    req: HttpRequest,
    id: web::Path<Uuid>,
    db: web::Data<DbPool>,
) -> impl Responder {
    let mut conn = match db.get().await {
        Ok(conn) => conn,
        Err(_) => return http_err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to connect to database"),
    };

    if let Err(err) = admin_check(&req, &mut conn).await {
        return err;
    }

    return match find_user_by_id(&mut conn, *id).await {
        Ok(Some(_)) => {
            match user_status(&mut conn, *id).await {
                Ok(status) => HttpResponse::Ok().json(MessageResponse { message: status }),
                Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
            }
        },
        Ok(None) => http_err(StatusCode::NOT_FOUND, "User not found"),
        Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
    };
}

#[utoipa::path(
    patch,
    path = "/api/admin/modify_status/{id}/{status}",
    responses(
        (status = 200, description = "Status successfully modified", content_type = "application/json", body = MessageResponse),
        (status = 401, description = "Invalid bearer token", content_type = "application/json", body = MessageResponse),
        (status = 403, description = "You are not an admin", content_type = "application/json", body = MessageResponse),
        (status = 404, description = "User not found", content_type = "application/json", body = MessageResponse),
        (status = 500, description = "Internal server error", content_type = "application/json", body = MessageResponse)
    )
)]
#[patch("/modify_status/{id}/{status}")]
pub async fn status_modify(
    req: HttpRequest,
    user_status: web::Path<UserStatusURL>,
    db: web::Data<DbPool>,
) -> impl Responder {
    let mut conn = match db.get().await {
        Ok(conn) => conn,
        Err(_) => return http_err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to connect to database"),
    };

    if let Err(err) = admin_check(&req, &mut conn).await {
        return err;
    }

    if user_status.status != "active" && user_status.status != "blocked" {
        return http_err(StatusCode::BAD_REQUEST, "Invalid status");
    }

    return match find_user_by_id(&mut conn, user_status.id).await {
        Ok(Some(_)) => {
            if modify_status(&mut conn, user_status.id, user_status.status.clone()).await.is_err() {
                return http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error");
            }

            if user_status.status == "blocked"
                && delete_user_refresh_tokens(&mut conn, user_status.id).await.is_err()
            {
                return http_err(StatusCode::INTERNAL_SERVER_ERROR, "Status changed but failed to revoke sessions");
            }

            HttpResponse::Ok().json(MessageResponse { message: "User status modified successfuly".to_string() })
        },
        Ok(None) => http_err(StatusCode::NOT_FOUND, "User not found"),
        Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
    };
}

#[utoipa::path(
    get,
    path = "/api/admin/users/count",
    params(UserCountQuery),
    responses(
        (status = 200, description = "Successfuly retrieve users", content_type = "application/json", body = IntResponse),
        (status = 400, description = "Invalid user range", content_type = "application/json", body = MessageResponse),
        (status = 401, description = "Invalid bearer token", content_type = "application/json", body = MessageResponse),
        (status = 403, description = "You are not an admin", content_type = "application/json", body = MessageResponse),
        (status = 500, description = "Internal server error", content_type = "application/json", body = MessageResponse)
    )
)]
#[get("/count")]
pub async fn users_count(
    req: HttpRequest,
    query: web::Query<UserCountQuery>,
    db: web::Data<DbPool>,
) -> impl Responder {
    let mut conn = match db.get().await {
        Ok(conn) => conn,
        Err(_) => return http_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to connect to database",
        ),
    };

    if let Err(err) = admin_check(&req, &mut conn).await {
        return err;
    }

    if let Some(status) = &query.status {
        if !is_valid_status(status) {
            return http_err(StatusCode::BAD_REQUEST, "Invalid status");
        }
    }

    match count_users(&mut conn, query.status.clone()).await {
        Ok(count) => HttpResponse::Ok().json(IntResponse { value: count }),
        Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
    }
}

#[utoipa::path(
    post,
    path = "/api/admin/users/list",
    request_body = UserRangeRequest,
    responses(
        (status = 200, description = "Successfuly retrieve users", content_type = "application/json", body = Vec<UserInfoExt>),
        (status = 400, description = "Invalid user range", content_type = "application/json", body = MessageResponse),
        (status = 401, description = "Invalid bearer token", content_type = "application/json", body = MessageResponse),
        (status = 403, description = "You are not an admin", content_type = "application/json", body = MessageResponse),
        (status = 500, description = "Internal server error", content_type = "application/json", body = MessageResponse)
    )
)]
#[post("/list")]
pub async fn users_list(
    req: HttpRequest,
    body: web::Json<UserRangeRequest>,
    db: web::Data<DbPool>,
) -> impl Responder {
    let mut conn = match db.get().await {
        Ok(conn) => conn,
        Err(_) => return http_err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to connect to database"),
    };

    if let Err(err) = admin_check(&req, &mut conn).await {
        return err;
    }

    if body.begin < 0 || body.end <= body.begin || body.end - body.begin > MAX_PAGE_SIZE {
        return http_err(StatusCode::BAD_REQUEST, "Invalid user range");
    }

    if let Some(status) = &body.status {
        if !is_valid_status(status) {
            return http_err(StatusCode::BAD_REQUEST, "Invalid status");
        }
    }

    match list_users(&mut conn, body.begin, body.end, body.status.clone()).await {
        Ok(users) => HttpResponse::Ok().json(users),
        Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
    }
}

#[utoipa::path(
    post,
    path = "/api/admin/users/search",
    request_body = SearchUsersRequest,
    responses(
        (status = 200, description = "Successfuly retrieve users", content_type = "application/json", body = Vec<UserInfoExt>),
        (status = 400, description = "Invalid user range", content_type = "application/json", body = MessageResponse),
        (status = 401, description = "Invalid bearer token", content_type = "application/json", body = MessageResponse),
        (status = 403, description = "You are not an admin", content_type = "application/json", body = MessageResponse),
        (status = 500, description = "Internal server error", content_type = "application/json", body = MessageResponse)
    )
)]
#[post("/search")]
pub async fn users_search(
    req: HttpRequest,
    body: web::Json<SearchUsersRequest>,
    db: web::Data<DbPool>,
) -> impl Responder {
    let mut conn = match db.get().await {
        Ok(conn) => conn,
        Err(_) => return http_err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to connect to database"),
    };

    if let Err(err) = admin_check(&req, &mut conn).await {
        return err;
    }

    let limit = body.limit.clamp(1, MAX_PAGE_SIZE);

    match search_users(&mut conn, body.search.clone(), limit).await {
        Ok(users) => HttpResponse::Ok().json(users),
        Err(_) => http_err(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
    }
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/admin")
            .wrap(from_fn(jwt_auth))
            .service(is_admin)
            .service(status_user)
            .service(status_modify)
            .service(web::scope("/users")
                .service(users_count)
                .service(users_list)
                .service(users_search)
        )
    ); 
}
