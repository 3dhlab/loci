# Loci

Loci connects points on 3D models to video evidence, timed transcripts, citations and shareable moments.

**[Quickstart](#quickstart)** · **[Developer docs](docs/README.md)** · **[Hosted walkthrough](#hosted-research-instance)** · **[Local demo video](#local-demo-walkthrough)** · **[Changelog](docs/CHANGELOG.md)**

## Quickstart

Use Docker Engine with Compose v2 or Docker Desktop, Python 3, internet access, and free ports 8000 and 8080. Clone the repository or open the root of a [release archive](https://github.com/3dhlab/loci/releases).

```sh
git clone https://github.com/3dhlab/loci.git
cd loci
python3 scripts/demo/init-env.py
docker compose build
docker compose up -d postgres redis
docker compose run --rm api alembic upgrade head
docker compose run --rm api python -m app.scripts.seed_demo
docker compose up -d --wait
python3 scripts/demo/verify.py
```

From a release archive, start at `python3 scripts/demo/init-env.py`. Use `docker-compose` if that is your Compose v2 command.

Open [localhost:8080/public](http://localhost:8080/public), select **Demo cube**, and choose an annotation. The [demo guide](docs/demo.md) covers setup details, upgrades, API authoring and replacing the sample content. The [authoring guide](docs/demo-authoring.md) enables the optional visual console.

## Private object authoring

[Build an object in the local editor or CLI](docs/object-authoring.md). Place a pin on a model, link clips from two recordings, and check each speaker’s transcript in the reader. The private workspace keeps a history of saved revisions.

[Watch the 84-second walkthrough and follow the timed guide](docs/media/object-authoring/README.md) · [Download the MP4](docs/media/object-authoring/object-authoring.mp4?raw=1) · [Test backup and recovery](docs/object-authoring-recovery.md)

## Documentation

- [Architecture](docs/architecture.md) · [API](apps/api/README.md) · [Web](apps/web/README.md)
- [Development checks](docs/validation.md) · [Contributing](.github/CONTRIBUTING.md) · [Support](.github/SUPPORT.md) · [Security](.github/SECURITY.md)

## Hosted research instance

[Explore the research collection](https://loci.threedeezy.com/public). In this one-minute tour, follow a point on Horse Rider across two recordings and cite the passage you want.

https://github.com/user-attachments/assets/3f20ec6d-4507-42e8-9a29-d03c897104a2

[Download MP4](docs/media/hosted-walkthrough.mp4?raw=1) · [Reader guide](docs/media/hosted-walkthrough.md) · [Timed guide](docs/media/hosted-walkthrough.vtt)

Original recording and editing by **Unlock Digital**, with citation highlights by the **3D Humanities Lab**. The presentation and depicted research retain [separate permissions](docs/media/README.md).

## Local demo walkthrough

Place a point on the generated cube, review two recordings and check a draft exchanged with an agent. This 33-second console tour uses generated examples and simulated API responses.

https://github.com/user-attachments/assets/1bdf15e5-b945-4f5d-8554-180be4b4e63c

[Download MP4](docs/media/demo-authoring/loci-demo-authoring.mp4?raw=1) · [Editor guide](docs/demo-authoring.md) · [Timed guide](docs/media/demo-authoring/transcript.md) · [Credits](docs/media/demo-authoring/README.md)

The **3D Humanities Lab** created the generated cube demonstration. **Unlock Digital** recorded this edition. Both tours use visual instructions and are silent.

## Project and license

Maintained by Craig Stevens. [Cite Loci](CITATION.cff) · [Report an issue](https://github.com/3dhlab/loci/issues) · [Apache 2.0 license](LICENSE) · [Licensing scope and attribution](docs/licensing/scope.md)
