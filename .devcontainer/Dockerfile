# Dev container: Microsoft's Ubuntu dev container base + Python, uv and Claude Code, without sudo
FROM mcr.microsoft.com/devcontainers/base:ubuntu

# uv and uvx, copied from Astral's official image (pin a version tag instead of "latest" if you want)
COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /uvx /usr/local/bin/

# Where uv keeps its Python installs (shared, outside any user's home),
# and the version uv uses by default for venvs and `uv run`
ENV UV_PYTHON_INSTALL_DIR=/opt/uv-python \
    UV_PYTHON=3.14
 
# Python 3.14 from uv, linked onto PATH as python, python3 and python3.14
RUN uv python install 3.14 \
 && PY="$(uv python find 3.14)" \
 && ln -sf "$PY" /usr/local/bin/python3.14 \
 && ln -sf "$PY" /usr/local/bin/python3 \
 && ln -sf "$PY" /usr/local/bin/python \
 && chmod -R a+rX /opt/uv-python
 
# Remove sudo and setuid/setgid bits so nothing in the container can gain root
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
 git \ 
 curl \
 && SUDO_FORCE_REMOVE=yes apt-get purge -y sudo \
 && rm -rf /etc/sudoers.d \
 && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/* \
 && (find / -xdev -type f -perm /6000 -exec chmod a-s {} + 2>/dev/null || true)
 
 RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y nodejs

RUN ARCH=$(dpkg --print-architecture) \
    && VERSION=$(curl -fsSL https://api.github.com/repos/quarto-dev/quarto-cli/releases/latest | jq -r .tag_name | sed 's/^v//') \
    && curl -fsSL -o /tmp/quarto.deb \
    "https://github.com/quarto-dev/quarto-cli/releases/download/v${VERSION}/quarto-${VERSION}-linux-${ARCH}.deb" \
    && apt-get update \
    && apt-get install -y /tmp/quarto.deb \
    && rm -rf /tmp/quarto.deb /var/lib/apt/lists/* \
    && quarto --version

# System libraries Playwright's Chromium needs (code-workspace browser tests).
# The browser itself is downloaded later, as vscode, with `npx playwright
# install chromium`. Keep the version in step with the one the tests use.
RUN npx -y playwright@1.65.1 install-deps chromium \
    && rm -rf /var/lib/apt/lists/* /root/.npm
    
# Everything below runs as the non-root "vscode" user that the base image provides
USER vscode

# Install Claude Code with the native installer (into ~/.local/bin)
RUN curl -fsSL https://claude.ai/install.sh | bash -s stable

ENV PATH="/home/vscode/.local/bin:${PATH}" \
    # Keep Claude Code's settings and sign-in in the claude-config volume
    CLAUDE_CONFIG_DIR=/home/vscode/.claude \
    # Updates are installed by rebuilding the image instead
    DISABLE_AUTOUPDATER=1 \
    # Use the image's Python; don't let uv download other Python builds
    UV_PYTHON_DOWNLOADS=never \
    # uv's cache and /workspace are on different filesystems; copy instead of linking
    UV_LINK_MODE=copy

# Created as vscode, so the named volume mounted here starts out owned by vscode
RUN mkdir -p /home/vscode/.claude

WORKDIR /workspace

# Keep the container running so you can exec into it
CMD ["sleep", "infinity"]