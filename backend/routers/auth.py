from fastapi import APIRouter, Depends, Response

from lib.auth import (
    firebase_session_account,
    get_current_user,
    login_account,
    logout_account,
    register_account,
)
from models.accounts import (
    AccountLogin,
    AccountResponse,
    AccountSignup,
    FirebaseSessionRequest,
)

router = APIRouter(prefix="/auth", tags=["accounts"])


@router.post("/signup", response_model=AccountResponse, status_code=201)
async def signup(account: AccountSignup, response: Response):
    return await register_account(account, response)


@router.post("/login", response_model=AccountResponse)
async def login(account: AccountLogin, response: Response):
    return await login_account(
        str(account.email), account.password, account.role, response
    )


@router.post("/firebase/session", response_model=AccountResponse)
async def firebase_session(session: FirebaseSessionRequest, response: Response):
    return await firebase_session_account(session, response)


@router.get("/me", response_model=AccountResponse)
async def me(user: dict = Depends(get_current_user)):
    from lib.auth import _public_account

    return _public_account(user)


@router.post("/logout", status_code=204)
async def logout(response: Response, user: dict = Depends(get_current_user)):
    await logout_account(response, user)
    response.status_code = 204
    return response
