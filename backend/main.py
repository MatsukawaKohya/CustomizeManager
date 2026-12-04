from fastapi import FastAPI

app = FastAPI(title="CustomizeManager API")

@app.get("/health")
def health():
    return {"status": "ok"}