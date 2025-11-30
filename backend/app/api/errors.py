from fastapi import HTTPException

def provider_down(e: Exception) -> HTTPException:
    return HTTPException(status_code=503, detail=f"Provider error: {e}")

def bad_request(msg: str) -> HTTPException:
    return HTTPException(status_code=400, detail=msg)
