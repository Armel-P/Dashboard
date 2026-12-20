use chrono::Utc;
use diesel::{dsl::exists, prelude::*, result::Error};
use diesel_async::{AsyncPgConnection, RunQueryDsl};
use serde_json::Value;
use uuid::Uuid;

use crate::{
    schema::users,
    structs::{db::User, records::MapRecord, requests::UserInfoExt},
};

pub async fn insert_user(
    conn: &mut AsyncPgConnection,
    mail: String,
    name: String,
    password_hash: String,
) -> Result<User, Error> {
    let user = User {
        id: Uuid::new_v4(),
        admin_level: false,
        status: "waiting".to_string(),
        mail,
        name,
        password_hash,
        dashboard_map: None,
        created_at: Utc::now(),
    };

    diesel::insert_into(users::table)
        .values(&user)
        .execute(conn)
        .await?;
    Ok(user)
}

pub async fn map_update(conn: &mut AsyncPgConnection, id: Uuid, map: Value) -> Result<(), Error> {
    diesel::update(users::table.find(id))
        .set(users::dashboard_map.eq(map))
        .execute(conn)
        .await?;
    Ok(())
}

pub async fn map_get(conn: &mut AsyncPgConnection, id: Uuid) -> Result<Option<MapRecord>, Error> {
    users::table
        .find(id)
        .select(MapRecord::as_select())
        .first(conn)
        .await
        .optional()
}

pub async fn delete_user(conn: &mut AsyncPgConnection, id: Uuid) -> Result<(), Error> {
    diesel::delete(users::table.find(id)).execute(conn).await?;
    Ok(())
}

pub async fn find_user_by_id(conn: &mut AsyncPgConnection, id: Uuid) -> Result<Option<User>, Error> {
    users::table
        .find(id)
        .select(User::as_select())
        .first(conn)
        .await
        .optional()
}

pub async fn find_user_by_mail(
    conn: &mut AsyncPgConnection,
    mail: String,
) -> Result<Option<User>, Error> {
    users::table
        .filter(users::mail.eq(mail))
        .select(User::as_select())
        .first(conn)
        .await
        .optional()
}

pub async fn user_exists(conn: &mut AsyncPgConnection, id: Uuid) -> Result<bool, Error> {
    diesel::select(exists(users::table.find(id)))
        .get_result(conn)
        .await
}


pub async fn user_status(conn: &mut AsyncPgConnection, id: Uuid) -> Result<String, Error> {
    users::table
        .find(id)
        .select(users::status)
        .first(conn)
        .await
}

pub async fn modify_status(conn: &mut AsyncPgConnection, id: Uuid, new_status: String) -> Result<(), Error> {
    diesel::update(users::table.find(id))
        .set(users::status.eq(new_status))
        .execute(conn)
        .await?;
    Ok(())
}

pub async fn is_user_admin(conn: &mut AsyncPgConnection, id: Uuid) -> Result<bool, Error> {
    users::table
        .find(id)
        .select(users::admin_level)
        .first(conn)
        .await
}

pub async fn count_users(
    conn: &mut AsyncPgConnection,
    status: Option<String>,
) -> Result<i64, Error> {
    let mut query = users::table.into_boxed::<diesel::pg::Pg>();
    if let Some(status) = status {
        query = query.filter(users::status.eq(status));
    }
    query.count().get_result(conn).await
}


pub async fn list_users(
    conn: &mut AsyncPgConnection,
    begin: i64, end: i64,
    status: Option<String>,
) -> Result<Vec<UserInfoExt>, Error> {
    let mut query = users::table.into_boxed::<diesel::pg::Pg>();
    if let Some(status) = status {
        query = query.filter(users::status.eq(status));
    }
    query
        .order((users::created_at.desc(), users::id.asc()))
        .offset(begin)
        .limit(end - begin)
        .select(UserInfoExt::as_select())
        .load::<UserInfoExt>(conn)
        .await
}

pub async fn search_users(
    conn: &mut AsyncPgConnection,
    search: String,
    limit: i64,
) -> Result<Vec<UserInfoExt>, Error> {
    let pattern = format!("%{}%", search.trim());

    users::table
        .filter(
            users::mail.ilike(pattern.clone())
                .or(users::name.ilike(pattern))
        )
        .order((users::created_at.desc(), users::id.asc()))
        .limit(limit)
        .select(UserInfoExt::as_select())
        .load::<UserInfoExt>(conn)
        .await
}
