"""unredact.tools - see what your files leak, then scrub them."""
from importlib.metadata import PackageNotFoundError, version

try:
    __version__ = version("unredact-tools")
except PackageNotFoundError:
    __version__ = "0.0.0+unknown"
