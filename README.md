# Tattva

An adaptive study companion. A student picks a topic and a goal, works through a short activity, and can pause or stop without losing work. A parent gets a plain summary of what was covered.

**Status:** hackathon prototype, not started. This repository holds the specification; the application will be built here.

## Setup

Keep the two repositories side by side:

```
projects/
  tattva/           this application
  knowledge_base/   teaching content
```

```bash
git clone https://github.com/zidduhhere/knowledge_base.git   # beside this folder, if missing
python3 -m pip install pyyaml                                # needs Python 3.10 or newer
python3 ../knowledge_base/knowledge/quadratics/validate.py   # run from this folder; expect 0 problems
```

## Documents

- [Architecture specification](docs/Tattva-V1.3-Architecture-Specification.md)
- [Architecture analysis](docs/Tattva-V1.3-Architecture-Analysis.md)

## Decide before building

- Language and framework for the app
- Where session and learner data is stored
- What the demo must show, and by when

The first planned component is the step marker, which checks a student's typed working. Its first test is the Arjun session in section 12 of the specification.
